import datetime
import json
import os
import urllib.error
import urllib.parse
import urllib.request


def require(condition, code):
    if not condition:
        raise SystemExit(code)


def today():
    return datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=3))).date().isoformat()


class GoogleRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, url):
        target = urllib.parse.urlsplit(url)
        require(target.scheme == "https" and target.netloc == "script.googleusercontent.com"
                and code in (302, 303), "CHECK_DEPLOYMENT_ACCESS")
        return super().redirect_request(req, fp, code, msg, headers, url)


def post(body):
    endpoint = os.getenv("REPORTS_ENDPOINT", "").strip()
    require(endpoint.startswith("https://script.google.com/macros/s/") and endpoint.endswith("/exec"),
            "CHECK_WEB_APP_URL")
    request = urllib.request.Request(endpoint, data=json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json"})
    try:
        with urllib.request.build_opener(GoogleRedirect).open(request, timeout=100) as reply:
            result = json.load(reply)
    except urllib.error.HTTPError as e:
        raise SystemExit("HTTP_%d" % e.code)
    except ValueError:
        raise SystemExit("NON_JSON_CHECK_DEPLOYMENT")
    except Exception:
        raise SystemExit("REQUEST_FAILED_CHECK_SHEET_BEFORE_RETRY")
    require(isinstance(result, dict), "BAD_RESPONSE")
    return result


def run():
    secret = os.getenv("USE_SECRET") == "true"
    apply = os.getenv("APPLY") == "true"
    require(secret or not apply, "PRIVATE_INPUT_REQUIRED")
    token = os.getenv("REPORTS_TOKEN")
    require(token, "MISSING_TOKEN")
    body = dict(type="reports", date=today(), rows=[], totals={})
    if secret:
        raw = os.getenv("REPORTS_PAYLOAD", "").strip().lstrip("\ufeff")
        require(raw, "MISSING_PAYLOAD")
        try:
            data = json.loads(raw)
        except ValueError:
            raise SystemExit("INVALID_JSON")
        require(isinstance(data, dict) and data.get("type", "reports") == "reports", "BAD_FORMAT")
        require(isinstance(data.get("rows"), list) and len(data["rows"]) == 32
                and all(isinstance(row, dict) for row in data["rows"]), "ROW_COUNT_OR_FORMAT")
        require(isinstance(data.get("totals"), dict) and data["totals"], "MISSING_TOTALS")
        require(isinstance(data.get("date"), str), "BAD_DATE")
        body.update({key: data[key] for key in ("rows", "date", "totals")})
        require(not apply or body["date"] == today(), "STALE_REPORT")
    for dry in ([True, False] if apply else [True]):
        result = post(dict(body, token=token, dryRun=dry))
        error = result.get("error")
        if not secret:
            require(result.get("ok") is False and error in ("ROW_COUNT", "عدد الجهات يجب أن يكون 32"),
                    "UNAUTHORIZED" if error == "UNAUTHORIZED" else "PROBE_FAILED")
            print("Probe passed")
            return
        if result.get("ok") is not True:
            codes = "UNAUTHORIZED ROW_COUNT CONFIG NAME DUPLICATE TOTALS VALUE LOCKED SHEET VERIFY STALE FORMAT"
            raise SystemExit(error if error in codes.split() else "REJECTED_CHECK_PRIVATE_SCRIPT")
        require(result.get("dryRun" if dry else "verified") is True
                and result.get("matchedRows" if dry else "updatedRows") == 32
                and result.get("date") == body["date"] and result.get("totals") == body["totals"],
                "RESPONSE_MISMATCH")
        require(not apply or result.get("guardVersion") == 1, "DEPLOY_GUARDED_SCRIPT_FIRST")
        print("Validation passed" if dry else "Readback verified")
    if apply:
        with open(os.environ["GITHUB_OUTPUT"], "a") as out:
            print("verified=true", file=out)


if __name__ == "__main__":
    try:
        run()
    except Exception:
        raise SystemExit("UNEXPECTED_CLIENT_ERROR")

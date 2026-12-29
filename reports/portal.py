"""Process exactly one pending request. No report data in logs or artifacts."""
import json
import os
from pathlib import Path
import sys
import time
import urllib.request
import uuid

ROOT = Path(os.environ['RUNNER_TEMP'])
URL = 'https://hail-report-desk.amusedraisin34.chatgpt.site/api/worker'
ID = ROOT / 'request-id'


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError('redirect')


def call(url, headers, data=None):
    req = urllib.request.Request(url, headers=headers, data=data)
    return urllib.request.build_opener(NoRedirect).open(req, timeout=35)


def portal(op):
    headers = {'OAI-Sites-Authorization': 'Bearer ' + os.environ['PORTAL_ACCESS'],
               'X-Agent': os.environ['PORTAL_AGENT'], 'X-Op': op}
    if ID.exists():
        headers['X-Request-Id'] = str(uuid.UUID(ID.read_text()))
    with call(URL, headers, b'') as r:
        if op == 'claim':
            if r.status == 204:
                print('No pending report')
                return
            if r.headers.get_content_type() != 'application/pdf':
                raise ValueError()
            ID.write_text(str(uuid.UUID(r.headers['X-Request-Id'])))
            pdf = r.read(5242881)
            if len(pdf) > 5242880 or not pdf.startswith(b'%PDF-'):
                raise ValueError()
            (ROOT / 'input.pdf').write_bytes(pdf)
            with open(os.environ['GITHUB_OUTPUT'], 'a') as f:
                print('received=true', file=f)
        elif not json.load(r).get('ready' if op == 'health' else 'ok'):
            raise ValueError()


def refresh():
    base = 'https://api.github.com/repos/' + os.environ['GITHUB_REPOSITORY'] + '/actions/'
    workflow = base + 'workflows/capture-and-deploy.yml/'
    headers = {'Authorization':'Bearer '+os.environ['GH_TOKEN'], 'Content-Type':'application/json'}
    def latest():
        with call(workflow+'runs?branch=main&event=workflow_dispatch&per_page=5',headers) as r:
            return json.load(r)['workflow_runs']
    previous = {run['id'] for run in latest()}
    with call(workflow+'dispatches', headers, b'{"ref":"main"}') as r:
        if r.status not in (200, 201, 204):
            raise ValueError()
    for _ in range(60):
        time.sleep(12)
        for run in latest():
            if run['id'] not in previous and run['actor']['login']=='github-actions[bot]':
                if run['status']=='completed':
                    if run['conclusion']!='success':
                        raise ValueError()
                    return
                break
    raise TimeoutError()


def main(mode):
    if mode=='write':
        import client
        os.environ.update(REPORTS_PAYLOAD=(ROOT/'payload.json').read_text(), USE_SECRET='true', APPLY='true')
        client.run()
    elif mode=='refresh':
        refresh()
    elif mode=='finish':
        if ID.exists():
            portal('invalid' if os.getenv('PARSE')=='failure' else
                   'failed' if os.getenv('WRITE')!='success' else
                   'done' if os.getenv('REFRESH')=='success' else 'screen_error')
    else:
        portal(mode)


if __name__=='__main__':
    try:
        main(sys.argv[1])
    except Exception:
        raise SystemExit('PORTAL_STEP_FAILED') from None

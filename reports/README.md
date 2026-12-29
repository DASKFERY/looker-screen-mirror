# Private report integration

Use a dedicated Apps Script web app. Back up any existing implementation and compare its schema before deployment. Enable the advanced Sheets service, authorize the owner for the target spreadsheet, and set the script properties REPORTS_TOKEN (same private value) and REPORTS_CONFIG. Never commit property values. Keep the existing /exec deployment URL when updating a compatible deployment.

Synthetic configuration fragment (requires 32 entries, one per row 2 through 33)

    {"fileId":"EXAMPLE","sheet":"EXAMPLE","nameKey":"name","fields":{"B":"b","C":"c","D":"d","E":"e","L":"l"},"entities":[{"row":2,"name":"Example","aliases":["Example alternate"],"sub":false}]}

Column A must contain the configured names. Set sub explicitly for every row. Map fields to the actual report keys. Totals must use those five keys and sum all supplied nonnegative integer values, including supplied protected values. Missing subdepartment D/E count as zero. Confirm these conventions privately against the daily source before use. Use ISO dates in Riyadh time. Test on a copy first. Review sheet permissions and restrict edits during updates. A failed readback may follow a successful commit. Inspect privately before retrying.

After merging, run Update reports manually with use_secret enabled and apply off. Only enable apply after validation. For automation the trusted producer must update the REPORTS_PAYLOAD secret, then send a repository_dispatch event of type daily-report-ready without any report data. This event authorizes a live write. Updating a secret alone does not dispatch it. The refresh job requests the existing capture workflow after verification. Dashboard source caching may delay visibility.

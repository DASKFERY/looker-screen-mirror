import json
import os
import unittest
from unittest.mock import patch
import client


class Tests(unittest.TestCase):
    def setUp(self):
        data = dict(rows=[dict(name=str(i),late=1,open=1,reopened=0,other=0) for i in range(32)], totals=dict(late=25,open=25,reopened=0,other=0), date=client.today())
        env = dict(REPORTS_TOKEN="test", REPORTS_PAYLOAD=json.dumps(data),
                   USE_SECRET="true", APPLY="true", GITHUB_OUTPUT=os.devnull)
        patcher = patch.dict(os.environ, env, clear=True)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.reply = dict(ok=True, matchedRows=32, dryRun=True, mainRows=25,extraRows=7,
                          date=data["date"], totals=data["totals"])

    def test_write(self):
        with patch("client.post", side_effect=[self.reply,dict(self.reply, dryRun=False, verified=True, updatedRows=32)]) as post:
            client.run()
            self.assertEqual([c.args[0]["dryRun"] for c in post.call_args_list],[True,False])

    def test_rejections(self):
        for change in [dict(ok=False,error="private"),dict(date="wrong"),dict(matchedRows=31),dict(totals={})]:
            with patch("client.post",return_value=dict(self.reply,**change)) as post:
                with self.assertRaises(SystemExit) as err:
                    client.run()
                self.assertNotIn("private",str(err.exception))
                self.assertEqual(post.call_count,1)

    def test_probe(self):
        os.environ.update(USE_SECRET="false", APPLY="false")
        with patch("client.post",return_value=dict(ok=False,error="ROW_COUNT")) as post:
            client.run()
            self.assertEqual(post.call_args.args[0]["rows"],[])

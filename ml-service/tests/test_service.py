"""Checks the FastAPI service against the real trained model. Skipped until the model is trained.

    .venv\\Scripts\\python -m unittest discover tests
"""
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TRAINED = (ROOT / "models/leethub/sasrec.pt").exists() and (ROOT / "data/processed/lh_items.parquet").exists()


@unittest.skipUnless(TRAINED, "train the LeetHub SASRec model first")
class Service(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from fastapi.testclient import TestClient
        import app
        cls.app = app
        cls.client = TestClient(app.app)
        cls.known = list(app.items["problem"][:30])  # real slugs the model knows

    def test_health(self):
        r = self.client.get("/health")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["problems"], len(self.app.items))

    def test_api_key_when_set(self):
        body = {"solved": self.known[:3], "k": 3}
        self.app.ML_API_KEY = "test-key"
        try:
            self.assertEqual(self.client.post("/recommend", json=body).status_code, 401)
            self.assertEqual(self.client.post("/recommend", json=body, headers={"X-API-Key": "wrong"}).status_code, 401)
            self.assertEqual(self.client.post("/skills", json={}).status_code, 401)
            self.assertEqual(self.client.post("/recommend", json=body, headers={"X-API-Key": "test-key"}).status_code, 200)
            self.assertEqual(self.client.get("/health").status_code, 200)  # health checks need no key
        finally:
            self.app.ML_API_KEY = None

    def test_recommends_k_unsolved_known_problems(self):
        r = self.client.post("/recommend", json={"solved": self.known, "k": 7}).json()
        slugs = [p["slug"] for p in r["problems"]]
        self.assertEqual(len(slugs), 7)
        self.assertEqual(len(set(slugs)), 7)
        self.assertFalse(set(slugs) & set(self.known))
        self.assertTrue(set(slugs) <= set(self.app.index))
        scores = [p["score"] for p in r["problems"]]
        self.assertEqual(scores, sorted(scores, reverse=True))

    def test_unknown_and_repeated_slugs_are_ignored(self):
        base = self.client.post("/recommend", json={"solved": self.known[:10]}).json()
        noisy = self.client.post("/recommend", json={"solved": ["not-a-problem"] + self.known[:10] + self.known[:3]}).json()
        self.assertEqual(noisy["known"], 10)
        self.assertEqual(base["problems"], noisy["problems"])

    def test_order_matters(self):
        a = self.client.post("/recommend", json={"solved": self.known[:20]}).json()["problems"]
        b = self.client.post("/recommend", json={"solved": self.known[:20][::-1]}).json()["problems"]
        self.assertNotEqual(a, b)

    def test_no_known_problems_returns_empty_with_reason(self):
        r = self.client.post("/recommend", json={"solved": ["not-a-problem"]}).json()
        self.assertEqual(r["problems"], [])
        self.assertIn("reason", r)

    def test_never_returns_solved_even_when_almost_everything_is_solved(self):
        all_but_three = list(self.app.items["problem"][3:])
        r = self.client.post("/recommend", json={"solved": all_but_three, "k": 10}).json()
        self.assertEqual(sorted(p["slug"] for p in r["problems"]), sorted(self.app.items["problem"][:3]))

    def test_bad_input_is_rejected(self):
        self.assertEqual(self.client.post("/recommend", json={"solved": ["two-sum"], "k": 0}).status_code, 422)
        self.assertEqual(self.client.post("/recommend", json={"solved": "two-sum"}).status_code, 422)


if __name__ == "__main__":
    unittest.main()

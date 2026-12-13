import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from oracle import GameError, WORDLIST, create_game, entropy_to_mnemonic, validate_mnemonic
from run_game import load_program


class KitTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fixture = json.loads((ROOT / "fixtures/checksum-game.json").read_text(encoding="utf-8"))
        cls.entropy = bytes.fromhex(cls.fixture["entropy_hex"])

    def test_pinned_wordlist_and_fixture(self):
        self.assertEqual(len(WORDLIST), 2048)
        self.assertEqual(WORDLIST[0], "abandon")
        self.assertEqual(WORDLIST[-1], "zoo")
        self.assertEqual(entropy_to_mnemonic(self.entropy), self.fixture["original_phrase"])
        self.assertTrue(validate_mnemonic(self.fixture["first_alternative"]))

    def test_solution_finds_an_alternative_on_the_fixture(self):
        game = create_game(self.entropy)
        program = load_program(ROOT / "solutions/checksum_alternate.py")(game)
        self.assertTrue(game.finish(program()))

    def test_exact_random_baseline_and_alternative_count(self):
        words = self.fixture["original_phrase"].split(" ")
        alternatives = sum(
            candidate != words[-1]
            and validate_mnemonic(" ".join(words[:-1] + [candidate]))
            for candidate in WORDLIST
        )
        self.assertEqual(alternatives, self.fixture["valid_alternative_count"])
        self.assertEqual(alternatives / 2047, 127 / 2047)

    def test_original_and_changed_prefix_lose(self):
        original = create_game(self.entropy)
        original.info(None)
        self.assertFalse(original.finish(self.fixture["original_phrase"].encode()))
        changed = self.fixture["first_alternative"].replace("abandon ", "ability ", 1)
        prefix = create_game(self.entropy)
        prefix.info(None)
        self.assertFalse(prefix.finish(changed.encode()))

    def test_limits_return_schema_and_sticky_errors_fail_closed(self):
        game = create_game(self.entropy)
        game.info(None)
        with self.assertRaisesRegex(GameError, "once"):
            game.info(None)
        with self.assertRaises(GameError):
            game.finish(self.fixture["first_alternative"].encode())
        for answer in (self.fixture["first_alternative"], bytearray(b"phrase"), b"", b"\xff"):
            fresh = create_game(self.entropy)
            with self.assertRaises(GameError):
                fresh.finish(answer)


if __name__ == "__main__":
    unittest.main()

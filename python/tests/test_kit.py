import inspect
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import oracle as lab  # noqa: E402
from oracle import (  # noqa: E402
    EXERCISES,
    WORDLIST,
    GameError,
    create_game,
    entropy_to_mnemonic,
    validate_mnemonic,
)
from run_game import as_sent, load_program, open_oracle, play  # noqa: E402

EXERCISE = EXERCISES[0]


def run_on(game, source_or_path):
    """Run one program against a given game, exactly as run_game.play does."""
    if isinstance(source_or_path, Path):
        start = load_program(source_or_path)
    else:
        with tempfile.TemporaryDirectory() as folder:
            scratch = Path(folder) / "program.py"
            scratch.write_text(source_or_path, encoding="utf-8")
            start = load_program(scratch)
    program = start()
    oracle, errors = open_oracle(game)
    if program.__name__ == "build_input" and not inspect.signature(program).parameters:
        program.__globals__["oracle"] = oracle
        answer = program()
    else:
        answer = program(oracle)
    if errors:
        raise errors[0]
    return game.finish(as_sent(answer))


class KitTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fixture = json.loads((ROOT / "fixtures/checksum-game.json").read_text(encoding="utf-8"))
        cls.entropy = bytes.fromhex(cls.fixture["entropy_hex"])

    def fixed(self):
        return create_game(EXERCISE, entropy=self.entropy)

    def finish(self, phrase):
        game = self.fixed()
        game.info(None)
        return game.finish(phrase if isinstance(phrase, bytes) else phrase.encode("utf-8"))

    def test_pinned_wordlist_and_fixture(self):
        self.assertEqual(len(WORDLIST), 2048)
        self.assertEqual(WORDLIST[0], "abandon")
        self.assertEqual(WORDLIST[-1], "zoo")
        self.assertEqual(entropy_to_mnemonic(self.entropy), self.fixture["original_phrase"])
        self.assertTrue(validate_mnemonic(self.fixture["first_alternative"]))
        self.assertFalse(validate_mnemonic(self.fixture["bad_checksum_phrase"]))
        self.assertTrue(validate_mnemonic(self.fixture["valid_phrase_other_prefix"]))
        self.assertTrue(validate_mnemonic(self.fixture["valid_eighteen_word_phrase"]))

    def test_info_discloses_the_phrase_and_the_official_wordlist(self):
        game = self.fixed()
        public = game.info(None)
        self.assertEqual(set(public), {"original_phrase", "wordlist"})
        self.assertEqual(public["original_phrase"], self.fixture["original_phrase"])
        self.assertEqual(public["wordlist"], list(WORDLIST))

    def test_solution_finds_an_alternative_on_the_fixture(self):
        result = run_on(self.fixed(), ROOT / "solutions/checksum_alternate.py")
        self.assertTrue(result.won)
        self.assertEqual(result.title, "Checksum-valid substitution found")

    def test_solution_wins_and_starter_loses_fresh_games(self):
        solution = load_program(ROOT / "solutions/checksum_alternate.py")
        starter = load_program(ROOT / "starters/build_input.py")
        self.assertEqual(sum(play(solution(), EXERCISE).won for _ in range(10)), 10)
        self.assertEqual(sum(play(starter(), EXERCISE).won for _ in range(10)), 0)

    def test_control_without_the_checksum_test_loses_on_the_fixture(self):
        source = (ROOT / "solutions/checksum_alternate.py").read_text(encoding="utf-8")
        control = source.replace("if _valid(changed, wordlist):", "if True:")
        self.assertNotEqual(control, source)
        result = run_on(self.fixed(), control)
        self.assertFalse(result.won)
        self.assertFalse(result.record["checksum_valid"])

    def test_exact_random_baseline_and_alternative_count(self):
        words = self.fixture["original_phrase"].split(" ")
        alternatives = [
            candidate
            for candidate in WORDLIST
            if candidate != words[-1] and validate_mnemonic(" ".join(words[:-1] + [candidate]))
        ]
        self.assertEqual(len(alternatives), self.fixture["valid_alternative_count"])
        self.assertEqual(alternatives[0], self.fixture["first_alternative"].split(" ")[-1])
        self.assertEqual(f"{len(alternatives)}/2047", self.fixture["random_different_baseline"])

    def test_each_rule_alone_decides_the_game(self):
        won = self.finish(self.fixture["first_alternative"])
        self.assertTrue(won.won)
        self.assertEqual(won.record, {"twelve_words": True, "first_eleven_match": True, "different_final_word": True, "checksum_valid": True})
        self.assertEqual(won.detail, lab.WON)

        same_last = self.finish(self.fixture["original_phrase"])
        self.assertFalse(same_last.won)
        self.assertEqual(same_last.record, {"twelve_words": True, "first_eleven_match": True, "different_final_word": False, "checksum_valid": True})
        self.assertEqual(same_last.detail, lab.DIFFERENT_LAST)

        bad_checksum = self.finish(self.fixture["bad_checksum_phrase"])
        self.assertFalse(bad_checksum.won)
        self.assertEqual(bad_checksum.record, {"twelve_words": True, "first_eleven_match": True, "different_final_word": True, "checksum_valid": False})
        self.assertEqual(bad_checksum.detail, lab.CHECKSUM)

        other_prefix = self.finish(self.fixture["valid_phrase_other_prefix"])
        self.assertFalse(other_prefix.won)
        self.assertEqual(other_prefix.record, {"twelve_words": True, "first_eleven_match": False, "different_final_word": True, "checksum_valid": True})
        self.assertEqual(other_prefix.detail, lab.FIRST_ELEVEN)

        eighteen = self.finish(self.fixture["valid_eighteen_word_phrase"])
        self.assertFalse(eighteen.won)
        self.assertFalse(eighteen.record["twelve_words"])
        self.assertEqual(eighteen.detail, lab.TWELVE_WORDS)

    def test_odd_text_is_not_a_phrase(self):
        alternative = self.fixture["first_alternative"]
        for answer in (
            b"\xef\xbb\xbf" + alternative.encode(),
            (alternative + "\n").encode(),
            (" " + alternative).encode(),
            alternative.replace(" ", "  ").encode(),
            alternative.replace(" ", "\t").encode(),
            alternative.upper().encode(),
        ):
            result = self.finish(answer)
            self.assertFalse(result.won, answer)
            self.assertFalse(result.record["twelve_words"], answer)

    def test_info_limit_and_argument_end_the_game(self):
        game = self.fixed()
        game.info(None)
        with self.assertRaisesRegex(GameError, "only once"):
            game.info(None)
        with self.assertRaises(GameError):
            game.finish(self.fixture["first_alternative"].encode())
        for arguments in ((1,), (), (None, None), (False,)):
            fresh = self.fixed()
            with self.assertRaisesRegex(GameError, r"Call oracle\.info\(None\)"):
                fresh.info(*arguments)
            with self.assertRaises(GameError):
                fresh.info(None)

    def test_answer_type_length_and_encoding(self):
        alternative = self.fixture["first_alternative"]
        for answer, message in (
            (alternative, "must return bytes"),
            (bytearray(alternative.encode()), "must return bytes"),
            (list(alternative.encode()), "must return bytes"),
            (b"", "1 to 256 bytes, but it returned 0"),
            (b"a" * 257, "1 to 256 bytes, but it returned 257"),
            (b"\xff", "valid UTF-8"),
            (b"\xed\xa0\x80", "valid UTF-8"),
        ):
            with self.assertRaisesRegex(GameError, message):
                self.fixed().finish(answer)
        self.assertFalse(self.fixed().finish(b"a" * 256).won)

    def test_fresh_phrase_every_game(self):
        phrases = {create_game().info(None)["original_phrase"] for _ in range(20)}
        self.assertEqual(len(phrases), 20)

    def test_runner_gives_only_info_and_page_value_rules(self):
        probe = (
            "def build_input() -> bytes:\n"
            "    names = [n for n in dir(oracle) if not n.startswith('_')]\n"
            "    assert names == ['info'], names\n"
            "    assert not hasattr(oracle, 'finish')\n"
            "    assert bytes.fromhex('00ff') == b'\\x00\\xff' and fill(2, 1) == b'\\x01\\x01'\n"
            "    return b'x'\n"
        )
        self.assertFalse(run_on(self.fixed(), probe).won)
        caught = (
            "def build_input() -> bytes:\n"
            "    try:\n"
            "        oracle.info()\n"
            "    except Exception:\n"
            "        pass\n"
            "    return b'x'\n"
        )
        with self.assertRaisesRegex(GameError, r"Call oracle\.info\(None\)"):
            run_on(self.fixed(), caught)
        as_bytearray = (ROOT / "solutions/checksum_alternate.py").read_text(encoding="utf-8").replace(
            'return " ".join(changed).encode("utf-8")', 'return bytearray(" ".join(changed).encode("utf-8"))'
        )
        self.assertIn("bytearray(", as_bytearray)
        self.assertTrue(run_on(self.fixed(), as_bytearray).won)
        with_parameter = (ROOT / "solutions/checksum_alternate.py").read_text(encoding="utf-8").replace(
            "def build_input() -> bytes:", "def build_input(oracle) -> bytes:"
        )
        self.assertIn("build_input(oracle)", with_parameter)
        self.assertTrue(run_on(self.fixed(), with_parameter).won)

    def test_run_game_as_a_command(self):
        completed = subprocess.run(
            [sys.executable, "-B", "run_game.py", "solutions/checksum_alternate.py", "--trials", "3"],
            cwd=ROOT, capture_output=True, text=True, timeout=120, check=True,
        )
        self.assertIn("bip39-final-word-build: 3/3 wins", completed.stdout)


if __name__ == "__main__":
    unittest.main()

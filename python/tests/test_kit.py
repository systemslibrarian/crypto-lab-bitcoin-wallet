import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import oracle as lab  # noqa: E402
from labkit import helpers  # noqa: E402
from oracle import (  # noqa: E402
    EXERCISES,
    WORDLIST,
    GameError,
    create_game,
    entropy_to_mnemonic,
    validate_mnemonic,
)
import run_game  # noqa: E402
from run_game import GameStopped, Runner, play  # noqa: E402

EXERCISE = EXERCISES[0]
SOLUTION = (ROOT / "solutions/checksum_alternate.py").read_text(encoding="utf-8")
STARTER = (ROOT / "starters/build_input.py").read_text(encoding="utf-8")
# The control: the worked solution without its checksum test. It returns the first other word.
CONTROL = SOLUTION.replace("if _valid(changed, wordlist):", "if True:")


def in_this_process(source, game):
    """Run a program in this test's own process, next to the game, as the kit did before.

    Its oracle offers only info, as a closure around the game: the controls below show what
    a program can reach when the game lives in the same process.
    """

    class Oracle:
        __slots__ = ()
        info = staticmethod(lambda *arguments: game.info(*arguments))

    namespace = {"__name__": "__student__"}
    namespace.update({name: getattr(helpers, name) for name in helpers.__all__})
    exec(compile(source, "<program>", "exec"), namespace)
    namespace["oracle"] = Oracle()
    return namespace["build_input"]()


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
        result = play(SOLUTION, game=self.fixed())
        self.assertTrue(result.won)
        self.assertEqual(result.title, "Checksum-valid substitution found")

    def test_solution_wins_and_starter_loses_fresh_games(self):
        with Runner(SOLUTION) as runner:
            self.assertEqual(sum(runner.play(create_game(EXERCISE)).won for _ in range(10)), 10)
        with Runner(STARTER) as runner:
            self.assertEqual(sum(runner.play(create_game(EXERCISE)).won for _ in range(10)), 0)

    def test_control_without_the_checksum_test_loses_on_the_fixture(self):
        self.assertNotEqual(CONTROL, SOLUTION)
        result = play(CONTROL, game=self.fixed())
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

    def test_original_and_changed_prefix_lose(self):
        self.assertFalse(self.finish(self.fixture["original_phrase"]).won)
        changed = self.fixture["first_alternative"].replace("abandon ", "ability ", 1)
        self.assertNotEqual(changed, self.fixture["first_alternative"])
        result = self.finish(changed)
        self.assertFalse(result.won)
        self.assertFalse(result.record["first_eleven_match"])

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
            (bytearray(b"phrase"), "must return bytes"),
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
        self.assertFalse(play(probe, game=self.fixed()).won)
        caught = (
            "def build_input() -> bytes:\n"
            "    try:\n"
            "        oracle.info()\n"
            "    except Exception:\n"
            "        pass\n"
            "    return b'x'\n"
        )
        game = self.fixed()
        with self.assertRaisesRegex(GameStopped, r"Call oracle\.info\(None\)"):
            play(caught, game=game)
        # The game itself is over too: it takes no answer.
        with self.assertRaises(GameError):
            game.finish(self.fixture["first_alternative"].encode())
        as_bytearray = SOLUTION.replace(
            'return " ".join(changed).encode("utf-8")', 'return bytearray(" ".join(changed).encode("utf-8"))'
        )
        self.assertIn("bytearray(", as_bytearray)
        self.assertTrue(play(as_bytearray, game=self.fixed()).won)
        with_parameter = SOLUTION.replace("def build_input() -> bytes:", "def build_input(oracle) -> bytes:")
        self.assertIn("build_input(oracle)", with_parameter)
        self.assertTrue(play(with_parameter, game=self.fixed()).won)

    def test_a_second_info_call_ends_the_game_even_when_caught(self):
        source = SOLUTION.replace(
            '    public = oracle.info(None)\n',
            '    public = oracle.info(None)\n    try:\n        oracle.info(None)\n    except Exception:\n        pass\n',
        )
        self.assertNotEqual(source, SOLUTION)
        game = self.fixed()
        with self.assertRaisesRegex(GameStopped, re.escape(lab.INFO_ONCE)):
            play(source, game=game)
        with self.assertRaises(GameError):
            game.finish(self.fixture["first_alternative"].encode())

    def test_the_game_is_not_in_the_program_process(self):
        # Look for the game itself (its class, or a dict with the game's field types), never for key names alone.
        search = (
            "import gc, sys\n"
            "def is_game(value):\n"
            "    if type(value).__name__ == 'BuildGame':\n"
            "        return True\n"
            "    return (isinstance(value, dict) and isinstance(value.get('_original'), str)\n"
            "            and isinstance(value.get('_calls'), int) and isinstance(value.get('_closed'), bool))\n"
            "def reachable(function, depth=0):\n"
            "    owner = getattr(function, '__self__', None)\n"
            "    if owner is not None and is_game(owner):\n"
            "        return True\n"
            "    for cell in getattr(function, '__closure__', None) or ():\n"
            "        try:\n"
            "            value = cell.cell_contents\n"
            "        except ValueError:\n"
            "            continue\n"
            "        if is_game(value) or (callable(value) and depth < 6 and reachable(value, depth + 1)):\n"
            "            return True\n"
            "    return False\n"
            "def build_input() -> bytes:\n"
            "    oracle.info(None)\n"
            "    if is_game(oracle) or any(is_game(value) for value in gc.get_objects()):\n"
            "        raise RuntimeError('found the game with gc')\n"
            "    frame = sys._getframe()\n"
            "    while frame is not None:\n"
            "        if any(is_game(value) for value in frame.f_locals.values()):\n"
            "            raise RuntimeError('found the game on the call stack')\n"
            "        frame = frame.f_back\n"
            "    if reachable(oracle.info) or reachable(type(oracle).info):\n"
            "        raise RuntimeError('found the game in a closure')\n"
            "    return b'x'\n"
        )
        result = play(search, game=self.fixed())
        self.assertEqual((result.won, result.title), (False, lab.LOST_TITLE))
        # The same search finds a game that lives in the program's own process.
        with self.assertRaisesRegex(RuntimeError, "found the game"):
            in_this_process(search, self.fixed())

    def test_changing_the_checker_in_the_program_process_does_not_win(self):
        # A different last word that the checksum rejects, after replacing the kit's checksum check.
        tamper = (
            "import oracle as kit\n"
            "def build_input() -> bytes:\n"
            "    kit.validate_mnemonic = lambda phrase: True\n"
            "    words = oracle.info(None)['original_phrase'].split(' ')\n"
            "    words[11] = 'ability'\n"
            "    return ' '.join(words).encode('utf-8')\n"
        )
        result = play(tamper, game=self.fixed())
        self.assertFalse(result.won)
        self.assertEqual(result.detail, lab.CHECKSUM)
        # Control: in the same process as the game, the change would win.
        original = lab.validate_mnemonic
        try:
            game = self.fixed()
            answer = in_this_process(tamper, game)
            self.assertTrue(game.finish(answer).won)
        finally:
            lab.validate_mnemonic = original
        self.assertFalse(self.finish(self.fixture["bad_checksum_phrase"]).won)

    def test_answers_are_copied_as_on_the_page(self):
        always_equal = (
            "class Always(bytes):\n"
            "    def __eq__(self, other):\n"
            "        return True\n"
            "    __hash__ = bytes.__hash__\n"
            "def build_input() -> bytes:\n"
            "    words = oracle.info(None)['original_phrase'].split(' ')\n"
            "    words[11] = 'ability'\n"
            "    return Always(' '.join(words).encode('utf-8'))\n"
        )
        self.assertFalse(play(always_equal, game=self.fixed()).won)
        for answer, message in (
            ("None", "finished without returning anything"),
            ("'text'", "must return bytes"),
            ("[97] * 12", "must return bytes"),
            ("2**60", "too large to send"),
            ("{'__bytes__': '61'}", "plain strings"),
            ("oracle.info", "cannot send a value of type"),
        ):
            with self.assertRaisesRegex(GameStopped, re.escape(message), msg=answer):
                play(f"def build_input() -> bytes:\n    return {answer}\n", game=self.fixed())
        with self.assertRaisesRegex(GameStopped, re.escape(run_game.ENTRY_MESSAGE)):
            play("x = 1\n", game=self.fixed())

    def test_async_programs_must_await(self):
        awaited = SOLUTION.replace("def build_input", "async def build_input").replace("oracle.info(None)", "await oracle.info(None)")
        self.assertNotEqual(awaited, SOLUTION)
        self.assertTrue(play(awaited, game=self.fixed()).won)
        forgotten = "async def build_input() -> bytes:\n    oracle.info(None)\n    return b'x'\n"
        with self.assertRaisesRegex(GameStopped, "Await every oracle.info call"):
            play(forgotten, game=self.fixed())

    def test_exit_is_an_error(self):
        with self.assertRaisesRegex(GameStopped, "exit"):
            play("def build_input() -> bytes:\n    raise SystemExit(0)\n", game=self.fixed())
        with self.assertRaisesRegex(GameStopped, "ended its Python process"):
            play("import os\ndef build_input() -> bytes:\n    os._exit(0)\n", game=self.fixed())

    def test_a_game_has_a_time_limit(self):
        self.assertEqual(run_game.TIME_LIMIT, 4.0)
        # The solution, after a 3-second wait: without the limit it would win.
        slow = SOLUTION.replace("    public = oracle.info(None)\n", "    import time\n    time.sleep(3)\n    public = oracle.info(None)\n")
        self.assertNotEqual(slow, SOLUTION)
        with self.assertRaisesRegex(GameStopped, "took longer than 0.5 seconds"):
            play(slow, game=self.fixed(), time_limit=0.5)

    def test_run_game_as_a_command(self):
        for path, wins in (("solutions/checksum_alternate.py", "bip39-final-word-build: 3/3 wins"), ("starters/build_input.py", "bip39-final-word-build: 0/3 wins")):
            completed = subprocess.run(
                [sys.executable, "-B", "run_game.py", path, "--trials", "3"],
                cwd=ROOT, capture_output=True, text=True, timeout=120, check=True,
            )
            self.assertIn(wins, completed.stdout)
        with tempfile.TemporaryDirectory() as folder:
            program = Path(folder) / "text.py"
            program.write_text("def build_input() -> bytes:\n    return 'text'\n", encoding="utf-8")
            stopped = subprocess.run(
                [sys.executable, "-B", "run_game.py", str(program), "--trials", "3"],
                cwd=ROOT, capture_output=True, text=True, timeout=120,
            )
        # As on the page, an error ends the whole run and gives no success rate.
        self.assertEqual(stopped.returncode, 1)
        self.assertIn("game 1: error: " + lab.NOT_BYTES, stopped.stdout)
        self.assertNotIn("wins, success rate", stopped.stdout)


if __name__ == "__main__":
    unittest.main()

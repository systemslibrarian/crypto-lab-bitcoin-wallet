"""The Bitcoin Wallet Challenge game, written again in plain Python for your own computer.

It follows the page: one call to info(None), the same checks of the answer in the same
order, and the same messages. run_game.py gives your program only the info method.
"""

import hashlib
import secrets
from pathlib import Path

EXERCISES = ("bip39-final-word-build",)
BIP39_WORDLIST_SHA256 = "187db04a869dd9bc7be80d21a86497d692c0db6abd3aa8cb6be5d618ff757fae"
MIN_ANSWER_BYTES = 1
MAX_ANSWER_BYTES = 256

# Every text that you can see. The page uses the same words.
INFO_ARGUMENT = "Call oracle.info(None), with None as its only argument."
INFO_ONCE = "oracle.info(None) may be called only once in each game."
NOT_BYTES = 'build_input() must return bytes, for example phrase.encode("utf-8").'
NOT_UTF8 = "build_input() must return valid UTF-8 text."
WON_TITLE = "Checksum-valid substitution found"
LOST_TITLE = "Phrase not accepted"
WON = "The first eleven words are unchanged, the last word is different, and the BIP-39 checksum accepts the new phrase."
TWELVE_WORDS = "Return exactly twelve words from the BIP-39 English word list, with one space between words and nothing else."
FIRST_ELEVEN = "The first eleven words must be the words of this game's phrase, in the same order."
DIFFERENT_LAST = "The last word must be different from the last word of this game's phrase."
CHECKSUM = "The BIP-39 checksum rejects the new phrase: its last word does not fit the first eleven."


def length_message(sent):
    return f"build_input() must return 1 to 256 bytes, but it returned {sent}."


class GameError(Exception):
    pass


class Result:
    """The result of one game: won, title, detail, and the four checks in record."""

    __slots__ = ("won", "title", "detail", "record")

    def __init__(self, won, title, detail, record):
        self.won, self.title, self.detail, self.record = won, title, detail, record

    def __bool__(self):
        raise TypeError("use result.won")

    def __repr__(self):
        return f"Result(won={self.won!r}, title={self.title!r})"


def _load_wordlist():
    path = Path(__file__).with_name("bip39_english.txt")
    raw = path.read_bytes()
    words = raw.decode("utf-8").splitlines()
    digest = hashlib.sha256("\n".join(words).encode("utf-8")).hexdigest()
    if len(words) != 2048 or len(set(words)) != 2048 or digest != BIP39_WORDLIST_SHA256:
        raise GameError("the bundled BIP-39 English vocabulary failed its pinned identity check")
    return tuple(words)


WORDLIST = _load_wordlist()


def entropy_to_mnemonic(entropy):
    if type(entropy) is not bytes or len(entropy) not in (16, 20, 24, 28, 32):
        raise GameError("BIP-39 entropy must be bytes of length 16, 20, 24, 28 or 32")
    entropy_bits = len(entropy) * 8
    checksum_bits = entropy_bits // 32
    combined = (int.from_bytes(entropy, "big") << checksum_bits) | (
        hashlib.sha256(entropy).digest()[0] >> (8 - checksum_bits)
    )
    count = (entropy_bits + checksum_bits) // 11
    return " ".join(
        WORDLIST[(combined >> (11 * (count - position - 1))) & 2047]
        for position in range(count)
    )


def validate_mnemonic(phrase):
    if type(phrase) is not str:
        return False
    words = phrase.strip().split()
    if len(words) not in (12, 15, 18, 21, 24):
        return False
    try:
        indices = [WORDLIST.index(word) for word in words]
    except ValueError:
        return False
    total_bits = len(indices) * 11
    entropy_bits = total_bits * 32 // 33
    checksum_bits = total_bits - entropy_bits
    combined = 0
    for index in indices:
        combined = (combined << 11) | index
    entropy = (combined >> checksum_bits).to_bytes(entropy_bits // 8, "big")
    supplied = combined & ((1 << checksum_bits) - 1)
    expected = hashlib.sha256(entropy).digest()[0] >> (8 - checksum_bits)
    return supplied == expected


def judge_phrase(candidate, original_phrase):
    """The four checks of one answer, each on its own, in the page's order."""
    original = original_phrase.split(" ")
    words = candidate.split(" ")
    twelve_words = len(words) == 12 and all(word in WORDLIST for word in words)
    first_eleven_match = twelve_words and words[:11] == original[:11]
    different_final_word = twelve_words and words[11] != original[11]
    checksum_valid = twelve_words and validate_mnemonic(candidate)
    won = first_eleven_match and different_final_word and checksum_valid
    if won:
        detail = WON
    elif not twelve_words:
        detail = TWELVE_WORDS
    elif not first_eleven_match:
        detail = FIRST_ELEVEN
    elif not different_final_word:
        detail = DIFFERENT_LAST
    else:
        detail = CHECKSUM
    record = {
        "twelve_words": twelve_words,
        "first_eleven_match": first_eleven_match,
        "different_final_word": different_final_word,
        "checksum_valid": checksum_valid,
    }
    return Result(won, WON_TITLE if won else LOST_TITLE, detail, record)


class BuildGame:
    def __init__(self, entropy=None):
        if entropy is None:
            entropy = secrets.token_bytes(16)
        if type(entropy) is not bytes or len(entropy) != 16:
            raise GameError("the Build game requires exactly 16 bytes of entropy")
        self._original = entropy_to_mnemonic(entropy)
        self._calls = 0
        self._failure = None
        self._closed = False

    def _check(self):
        if self._failure is not None:
            raise self._failure
        if self._closed:
            raise GameError("This game has ended. Start a fresh game.")

    def _fail(self, message):
        self._failure = GameError(message)
        raise self._failure

    def info(self, *arguments):
        """Return {"original_phrase": twelve words in one text, "wordlist": the 2,048 words}."""
        self._check()
        # As on the page: one argument arrives as itself, none or several as a list.
        argument = arguments[0] if len(arguments) == 1 else list(arguments)
        if argument is not None:
            self._fail(INFO_ARGUMENT)
        self._calls += 1
        if self._calls > 1:
            self._fail(INFO_ONCE)
        return {"original_phrase": self._original, "wordlist": list(WORDLIST)}

    def finish(self, answer):
        self._check()
        if type(answer) is not bytes:
            self._fail(NOT_BYTES)
        if not MIN_ANSWER_BYTES <= len(answer) <= MAX_ANSWER_BYTES:
            self._fail(length_message(len(answer)))
        try:
            # Plain UTF-8: a byte-order mark stays in the text, as on the page.
            candidate = answer.decode("utf-8", errors="strict")
        except UnicodeDecodeError:
            self._fail(NOT_UTF8)
        self._closed = True
        return judge_phrase(candidate, self._original)


def create_game(exercise=EXERCISES[0], entropy=None):
    if exercise not in EXERCISES:
        raise GameError(f"unknown exercise {exercise!r}; this kit has {', '.join(EXERCISES)}")
    return BuildGame(entropy)

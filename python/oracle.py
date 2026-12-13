"""Native mirror of Bitcoin Wallet's BIP-39 final-word Build game."""

import hashlib
import secrets
from pathlib import Path

BIP39_WORDLIST_SHA256 = "187db04a869dd9bc7be80d21a86497d692c0db6abd3aa8cb6be5d618ff757fae"


class GameError(Exception):
    pass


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
            raise GameError("this game has ended")

    def _fail(self, message):
        self._failure = GameError(message)
        raise self._failure

    def info(self, argument):
        self._check()
        if argument is not None:
            self._fail("call info(None)")
        self._calls += 1
        if self._calls > 1:
            self._fail("info may be called once")
        return {"original_phrase": self._original, "wordlist": list(WORDLIST)}

    def finish(self, answer):
        self._check()
        if type(answer) is not bytes:
            self._fail("build_input() must return bytes containing UTF-8 text")
        if not 1 <= len(answer) <= 256:
            self._fail("build_input() must return between 1 and 256 bytes")
        try:
            candidate = answer.decode("utf-8", errors="strict")
        except UnicodeDecodeError:
            self._fail("build_input() must contain valid UTF-8 text")
        words = candidate.split(" ")
        original = self._original.split(" ")
        self._closed = True
        return (
            len(words) == 12
            and all(word in WORDLIST for word in words)
            and words[:11] == original[:11]
            and words[11] != original[11]
            and validate_mnemonic(candidate)
        )


def create_game(entropy=None):
    return BuildGame(entropy)

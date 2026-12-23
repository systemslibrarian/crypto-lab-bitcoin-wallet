import hashlib


def _valid(words: list[str], wordlist: list[str]) -> bool:
    # Put the twelve 11-bit word numbers side by side: 132 bits in one integer.
    combined = 0
    for word in words:
        combined = (combined << 11) | wordlist.index(word)
    # The first 128 bits are the entropy, the last 4 bits are the checksum.
    entropy = (combined >> 4).to_bytes(16, "big")
    checksum = combined & 15
    # BIP-39: the checksum is the first 4 bits of SHA-256(entropy).
    return checksum == hashlib.sha256(entropy).digest()[0] >> 4


def build_input() -> bytes:
    public = oracle.info(None)
    words = public["original_phrase"].split(" ")
    wordlist = public["wordlist"]
    # Try every other last word. The first eleven words stay the same, so only
    # the last 7 entropy bits and the 4 checksum bits change. Exactly 127 of
    # the 2,047 other words pass, so the search always finds one.
    for candidate in wordlist:
        if candidate == words[-1]:
            continue
        changed = words[:-1] + [candidate]
        if _valid(changed, wordlist):
            return " ".join(changed).encode("utf-8")
    raise RuntimeError("the BIP-39 final-word search found no alternative")

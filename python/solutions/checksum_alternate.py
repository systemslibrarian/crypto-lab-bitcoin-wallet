import hashlib


def _valid(words: list[str], wordlist: list[str]) -> bool:
    combined = 0
    for word in words:
        combined = (combined << 11) | wordlist.index(word)
    entropy = (combined >> 4).to_bytes(16, "big")
    checksum = combined & 15
    return checksum == hashlib.sha256(entropy).digest()[0] >> 4


def build_input() -> bytes:
    public = oracle.info(None)
    words = public["original_phrase"].split(" ")
    wordlist = public["wordlist"]
    for candidate in wordlist:
        if candidate == words[-1]:
            continue
        changed = words[:-1] + [candidate]
        if _valid(changed, wordlist):
            return " ".join(changed).encode("utf-8")
    raise RuntimeError("the BIP-39 final-word search found no alternative")

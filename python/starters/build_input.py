def build_input() -> bytes:
    public = oracle.info(None)                    # the only call: a dict with two keys
    words = public["original_phrase"].split(" ")  # the twelve words of this game
    wordlist = public["wordlist"]                 # 2,048 words; wordlist.index(w) is the number of w
    # A word stands for 11 bits. The 132 bits of the twelve words are
    # 128 entropy bits and then 4 checksum bits. You may import hashlib.
    # TODO: keep words[0] to words[10] and put a different last word in words[11]
    # so that the BIP-39 checksum still accepts the new phrase.
    new_words = list(words)
    return " ".join(new_words).encode("utf-8")

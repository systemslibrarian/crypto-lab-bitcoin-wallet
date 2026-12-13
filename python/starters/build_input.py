def build_input() -> bytes:
    public = oracle.info(None)
    original_phrase = public["original_phrase"]
    wordlist = public["wordlist"]
    # TODO: keep the first eleven words and choose a different final word
    # whose four checksum bits match the entropy encoded by the full phrase.
    _ = wordlist
    return original_phrase.encode("utf-8")

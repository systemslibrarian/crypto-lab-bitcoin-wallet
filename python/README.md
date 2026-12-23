# Bitcoin Wallet Python Challenge kit

This kit runs the same game as the Challenge on the page, on your own computer. It needs Python 3.10 or newer and nothing else: no network and no extra packages. The phrases are made fresh for this classroom game. Never type a phrase that holds real money into this kit, the page, or any other program you do not trust.

## Start here

Run the worked solution against 20 fresh games:

```bash
python3 run_game.py solutions/checksum_alternate.py --trials 20
```

Then copy `starters/build_input.py`, write your own `build_input()`, and run your file the same way. With 20 games or fewer, each game prints its result; at the end you see the wins, the success rate and a 95% interval.

## The exercise: build a checksum-valid substitution

BIP-39 turns 128 random bits (the entropy) into twelve words. It adds 4 checksum bits, the first 4 bits of SHA-256 of the entropy, and splits the 132 bits into twelve groups of 11 bits. Each group is the number of one word in the official list of 2,048 English words (`bip39_english.txt`).

- Your program defines `def build_input() -> bytes:`.
- It may call `oracle.info(None)` once in each game. The call returns a dict: `"original_phrase"` (the twelve words of this game in one text) and `"wordlist"` (the 2,048 words; `wordlist.index(word)` is the number of a word). Nothing in this game is secret.
- It returns the new phrase as UTF-8 bytes, 1 to 256 bytes long: exactly twelve words from the list with one space between words, for example `" ".join(words).encode("utf-8")`.

You win a game when all three rules hold:

1. the first eleven words are the words of this game's phrase, in the same order;
2. the last word is different from the last word of this game's phrase;
3. the BIP-39 checksum accepts the new phrase.

A call to `oracle.info` with another argument, a second call, or an answer that is not bytes, has the wrong length or is not valid UTF-8 ends the game as an error, also when your program catches the error. As on the page, `oracle` has only the `info` method, and the helpers `hex`, `xor`, `blocks`, `concat`, `equal`, `complement` and `fill` are in scope.

## What to expect

The worked solution tries every other last word and wins every game. A random different last word wins 127 times out of 2,047 (about 6.2%): with the first eleven words fixed, exactly 128 last words pass the checksum, and one of them is the original word. A win shows that the checksum accepts a phrase; it does not show that the phrase belongs to your wallet.

## What is in the kit

- `run_game.py`: plays fresh games with your program and counts the wins.
- `oracle.py`: the game itself, with the same rules and messages as the page.
- `starters/build_input.py`: the starting point, with one `# TODO`.
- `solutions/checksum_alternate.py`: the worked solution, with comments.
- `fixtures/checksum-game.json`: fixed values, computed independently, that the tests check.
- `labkit/`: the byte helpers that the page also gives your program.
- `tests/`: the kit's own tests. Run them with `python3 -m unittest discover -s tests -v`.

# Bitcoin Wallet Python Challenge kit

This kit mirrors the browser’s BIP-39 final-word Build game without network access or third-party packages. It is for synthetic classroom phrases only. Never paste a mnemonic that controls real funds into this kit, the browser lab, or any other untrusted program.

Run the worked solution against fresh phrases:

```bash
python3 run_game.py solutions/checksum_alternate.py --trials 20
```

Then copy `starters/build_input.py`, implement `build_input() -> bytes`, and pass that file to `run_game.py`. Each trial exposes `oracle.info(None)`, containing a fresh public `original_phrase` and the pinned official 2,048-word English `wordlist`. The return value must be UTF-8 bytes containing twelve words: the first eleven unchanged, a different final word, and a valid BIP-39 checksum.

The enumerating solution succeeds on every valid fresh phrase. A uniformly random final word chosen from the 2,047 words other than the supplied one succeeds with exact probability 127/2047. `N` repeats independent fresh phrases; the Wilson interval describes the measured Build success rate, not a distinguishing advantage or a claim that the checksum authenticates a wallet.

Run the kit tests with:

```bash
python3 -m unittest discover -s tests -v
```

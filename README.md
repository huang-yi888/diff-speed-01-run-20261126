# diff-speed-01-run-20261126 entry

A faster drop-in for makefun-diff 1.0.0: `solve.js` exports `run(input)` returning the same
`makefun-diff/1` patch string for every `{ old, new }` input, computed with a typed-array Myers
search (line hashing, prefix/suffix trim, deletion tie-break, full snakes). `main.ts` is the
harness driver: it reads /input/cases.json and writes /output/answers.json.

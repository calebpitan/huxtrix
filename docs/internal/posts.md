# Posts

## Purpose

A published post is read at `/<username>/<segment>`. This file covers how one is read and drawn.

## Limits

### Every budget is paid per view

Nothing about a drawn post is cached in this release: each page view reduces the stored body and
draws it again. The budgets in `packages/content/src/body/limits.ts` bound that cost.

- Drawing costs about 38 µs and 190 bytes of HTML a node. `READABLE_MAX_NODES` is 5,000: about 0.26
  s and 1 MB of HTML. At 20,000 nodes it was 0.8 s and 3.9 MB. A real 10,000-word article is about
  2,000 nodes.
- Equations: at most 200 (`EQUATION_MAX_COUNT`), 4,000 source characters each
  (`EQUATION_MAX_LENGTH`), 10,000 in one post (`EQUATION_MAX_POST`). KaTeX writes about 98 bytes of
  HTML a source character: 200 equations made 4.9 MB from 61 KB of source. `maxExpand` is 500, so a
  108-character macro bomb is a 275-byte error, not 90 KB of formula.
- Coloured code: at most 5,000 characters a block (`CODE_HIGHLIGHT_MAX_BLOCK`) and 10,000 a post
  (`CODE_HIGHLIGHT_MAX_POST`); past either, a block is drawn plain. Several grammars the picker
  offers are quadratic on simple repeated input. Measured with `lowlight.highlight` and
  `createLowlight(all)` on a quiet machine:

  | lang, input                        | 5,000 chars | 10,000    | 20,000        |
  | ---------------------------------- | ----------- | --------- | ------------- |
  | `livescript`, `_a` repeated        | 184 ms      | 721 ms    | 3,013 ms      |
  | `c`, `<<EOF\n` then `a\n` repeated | 127         | 496       | 2,018         |
  | `cpp` / `arduino`, same            | 120 / 127   | 470 / 472 | 1,921 / 1,922 |
  | `graphql`, `_a`                    | 93          | 381       | 1,580         |
  | `java`, `_a`                       | 84          | 328       | 1,376         |
  | `x86asm`, ` \n`                    | 74          | 281       | 1,111         |

  At the old budgets (20,000 a block, 50,000 a post) one `arduino` post took 4.5 s to colour. At the
  new ones the worst post found costs about 0.4 s. No test asserts on elapsed time.

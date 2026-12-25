'use client';

import type { PlateEditor } from 'platejs/react';

import {
  insertCodeBlock,
  toggleCodeBlock,
  unwrapCodeBlock,
} from '@platejs/code-block';
import { triggerFloatingLink } from '@platejs/link/react';
import { toggleList } from '@platejs/list-classic';
import { insertEquation, insertInlineEquation } from '@platejs/math';
import { SuggestionPlugin } from '@platejs/suggestion/react';
import {
  type NodeEntry,
  type Path,
  type TElement,
  KEYS,
  PathApi,
} from 'platejs';

import { insertImageFiles } from '@/components/editor/insert-image';

const createBlockquote = (editor: PlateEditor) => ({
  children: [editor.api.create.block({ type: KEYS.p })],
  type: KEYS.blockquote,
});

const selectBlockquoteStart = (editor: PlateEditor, path: Path) => {
  const start = editor.api.start(path.concat([0]));

  if (start) {
    editor.tf.select(start);
  }
};

const insertBlockMap: Record<
  string,
  (editor: PlateEditor, type: string) => void
> = {
  [KEYS.codeBlock]: (editor) => insertCodeBlock(editor, { select: true }),
  [KEYS.equation]: (editor) => insertEquation(editor, { select: true }),
  [KEYS.img]: (editor) => insertImageFiles(editor),
};

const insertInlineMap: Record<
  string,
  (editor: PlateEditor, type: string) => void
> = {
  [KEYS.inlineEquation]: (editor) =>
    insertInlineEquation(editor, '', { select: true }),
  [KEYS.link]: (editor) => triggerFloatingLink(editor, { focused: true }),
};

/**
 * A divider after the block at `path`, with the cursor on an empty paragraph after it, as the
 * `---` shortcut leaves it. A divider is void: a cursor left on it drops what is typed.
 */
const insertDivider = (
  editor: PlateEditor,
  path: Path,
  isCurrentBlockEmpty: boolean
) => {
  const dividerPath = PathApi.next(path);
  const linePath = PathApi.next(dividerPath);

  editor.tf.insertNodes(
    { children: [{ text: '' }], type: KEYS.hr },
    { at: dividerPath }
  );

  const next = editor.api.node<TElement>(linePath);

  if (!next || next[0].type !== KEYS.p || !editor.api.isEmpty(next[0])) {
    editor.tf.insertNodes(editor.api.create.block({ type: KEYS.p }), {
      at: linePath,
    });
  }

  editor.tf.select(editor.api.start(linePath) ?? linePath);

  if (isCurrentBlockEmpty) {
    editor.getApi(SuggestionPlugin).suggestion.withoutSuggestions(() => {
      editor.tf.removeNodes({ at: path });
    });
  }
};

const LIST_KEYS = [KEYS.ulClassic, KEYS.olClassic, KEYS.taskList];

const isListType = (editor: PlateEditor, type: string) =>
  LIST_KEYS.some((key) => editor.getType(key) === type);

const isInCodeBlock = (editor: PlateEditor) =>
  editor.api.some({ match: { type: editor.getType(KEYS.codeBlock) } });

/**
 * The list or code block the cursor is in, at its own level: the outermost list, or the code
 * block. A block inserted inside either is torn apart by its normalizer, which moves a list
 * item's stray child in front of its text and removes the text.
 */
const blockContainer = (
  editor: PlateEditor
): { kind: 'code' | 'list'; path: Path } | undefined => {
  const code = editor.api.above({
    match: { type: editor.getType(KEYS.codeBlock) },
  });

  if (code) return { kind: 'code', path: code[1] };

  const list = editor.api.above({
    match: { type: LIST_KEYS.map((key) => editor.getType(key)) },
    mode: 'highest',
  });

  if (list) return { kind: 'list', path: list[1] };
};

/** A list of `type` with one empty item, at `at`, with the cursor in the item. */
const insertEmptyList = (editor: PlateEditor, type: string, at: Path) => {
  const item = {
    children: [{ children: [{ text: '' }], type: editor.getType(KEYS.lic) }],
    type: editor.getType(KEYS.li),
    ...(type === editor.getType(KEYS.taskList) ? { checked: false } : {}),
  };

  editor.tf.insertNodes({ children: [item], type }, { at });
  editor.tf.select(editor.api.start(at.concat([0, 0])) ?? at);
};

export const insertBlock = (editor: PlateEditor, type: string) => {
  editor.tf.withoutNormalizing(() => {
    const container = blockContainer(editor);

    // From inside a list or a code block, the new block goes after it, at its level, and the
    // item or code line the cursor was in is left as it is. A list chosen in a list still nests.
    if (container && !(container.kind === 'list' && isListType(editor, type))) {
      const at = PathApi.next(container.path);

      if (isListType(editor, type)) {
        insertEmptyList(editor, type, at);

        return;
      }

      editor.tf.insertNodes(editor.api.create.block({ type: KEYS.p }), {
        at,
        select: true,
      });

      // The empty paragraph is the block chosen; any other replaces it below.
      if (type === KEYS.p) return;
    }

    const block = editor.api.block();

    if (!block) return;

    const [currentNode, path] = block;
    const isCurrentBlockEmpty = editor.api.isEmpty(currentNode);
    const isSameBlockType = type === getBlockType(currentNode);

    if (type === KEYS.blockquote) {
      const insertPath = PathApi.next(path);

      editor.tf.insertNodes(createBlockquote(editor), { at: insertPath });

      if (!isSameBlockType && isCurrentBlockEmpty) {
        editor.getApi(SuggestionPlugin).suggestion.withoutSuggestions(() => {
          editor.tf.removeNodes({ at: path });
        });
      }

      selectBlockquoteStart(
        editor,
        isCurrentBlockEmpty && !isSameBlockType ? path : insertPath
      );

      return;
    }
    if (type === KEYS.hr) {
      insertDivider(editor, path, isCurrentBlockEmpty);

      return;
    }
    if (type in insertBlockMap) {
      insertBlockMap[type](editor, type);
    } else {
      editor.tf.insertNodes(editor.api.create.block({ type }), {
        at: PathApi.next(path),
        select: true,
      });
    }
    if (!isSameBlockType) {
      editor.getApi(SuggestionPlugin).suggestion.withoutSuggestions(() => {
        editor.tf.removeNodes({ previousEmptyBlock: true });
      });
    }
  });
};

export const insertInlineElement = (editor: PlateEditor, type: string) => {
  // A code line holds plain text only.
  if (isInCodeBlock(editor)) return;
  if (insertInlineMap[type]) {
    insertInlineMap[type](editor, type);
  }
};

const setBlockMap: Record<string, (editor: PlateEditor, type: string) => void> = {
  [KEYS.codeBlock]: (editor) => toggleCodeBlock(editor),
  [KEYS.olClassic]: (editor) =>
    toggleList(editor, { type: editor.getType(KEYS.olClassic) }),
  [KEYS.taskList]: (editor) =>
    toggleList(editor, { type: editor.getType(KEYS.taskList) }),
  [KEYS.ulClassic]: (editor) =>
    toggleList(editor, { type: editor.getType(KEYS.ulClassic) }),
};

export const setBlockType = (
  editor: PlateEditor,
  type: string,
  { at }: { at?: Path } = {}
) => {
  editor.tf.withoutNormalizing(() => {
    // From a code line, the code block becomes paragraphs, one per line, and the choice then
    // applies to the line the cursor is in, as from a paragraph. Code itself toggles it back.
    if (type !== KEYS.codeBlock && !at && isInCodeBlock(editor)) {
      unwrapCodeBlock(editor);
    }
    if (type === KEYS.blockquote) {
      const target = at ?? editor.selection;

      if (!target || editor.api.some({ at: target, match: { type } })) {
        return;
      }

      editor.tf.toggleBlock(type, {
        ...(at ? { at } : {}),
        wrap: true,
      });

      return;
    }

    const setEntry = (entry: NodeEntry<TElement>) => {
      const [node, path] = entry;

      if (type in setBlockMap) {
        return setBlockMap[type](editor, type);
      }
      if (node.type !== type) {
        editor.tf.setNodes({ type }, { at: path });
      }
    };

    if (at) {
      const entry = editor.api.node<TElement>(at);

      if (entry) {
        setEntry(entry);

        return;
      }
    }

    const entries = editor.api.blocks({ mode: 'lowest' });

    entries.forEach((entry) => setEntry(entry));
  });
};

export const getBlockType = (block: TElement) => {
  return block.type;
};
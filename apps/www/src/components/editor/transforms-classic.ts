'use client';

import type { PlateEditor } from 'platejs/react';

import { insertCodeBlock, toggleCodeBlock } from '@platejs/code-block';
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

export const insertBlock = (editor: PlateEditor, type: string) => {
  editor.tf.withoutNormalizing(() => {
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
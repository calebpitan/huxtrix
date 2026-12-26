import {
  BaseBlockquotePlugin,
  BaseH1Plugin,
  BaseH2Plugin,
  BaseH3Plugin,
  BaseHorizontalRulePlugin,
} from '@platejs/basic-nodes'
import { BaseCodeLinePlugin } from '@platejs/code-block'
import {
  BaseBulletedListPlugin,
  BaseListItemContentPlugin,
  BaseListItemPlugin,
  BaseListPlugin,
  BaseNumberedListPlugin,
  BaseTaskListPlugin,
} from '@platejs/list-classic'

import { BaseParagraphPlugin } from 'platejs'
import type { SlateElementProps } from 'platejs/static'
import { SlateElement } from 'platejs/static'

import { BaseBasicMarksKit } from '@/components/editor/plugins/basic-marks-base-kit'
import { BlockquoteElementStatic } from '@/components/ui/blockquote-node-static'
import { CodeLineElementStatic } from '@/components/ui/code-block-node-static'
import {
  H2ElementStatic,
  H3ElementStatic,
  H4ElementStatic,
} from '@/components/ui/heading-node-static'
import { HrElementStatic } from '@/components/ui/hr-node-static'
import { ParagraphElementStatic } from '@/components/ui/paragraph-node-static'

import { StaticListItemElement } from './StaticListItemElement'

function BulletedList(props: SlateElementProps) {
  return <SlateElement {...props} as="ul" className="my-2 list-disc ps-6" />
}

function NumberedList(props: SlateElementProps) {
  return <SlateElement {...props} as="ol" className="my-2 list-decimal ps-6" />
}

function TaskList(props: SlateElementProps) {
  return <SlateElement {...props} as="ul" className="my-2 list-none ps-1" />
}

function ListItemContent(props: SlateElementProps) {
  return <SlateElement {...props} />
}

/**
 * The static body plugins every reader of a stored body shares, in the browser and on the server:
 * lines, headings, quotes, rules, the marks, code lines and lists. Each reader adds its own code
 * block, links, equations and images. A body's title is the page's `<h1>`, so the body's headings
 * move one level down, as the editor shows them.
 */
export const BodyStaticPlugins = [
  BaseParagraphPlugin.withComponent(ParagraphElementStatic),
  BaseH1Plugin.withComponent(H2ElementStatic),
  BaseH2Plugin.withComponent(H3ElementStatic),
  BaseH3Plugin.withComponent(H4ElementStatic),
  BaseBlockquotePlugin.withComponent(BlockquoteElementStatic),
  BaseHorizontalRulePlugin.withComponent(HrElementStatic),
  ...BaseBasicMarksKit,
  BaseCodeLinePlugin.withComponent(CodeLineElementStatic),
  BaseListPlugin,
  BaseBulletedListPlugin.withComponent(BulletedList),
  BaseNumberedListPlugin.withComponent(NumberedList),
  BaseTaskListPlugin.withComponent(TaskList),
  BaseListItemPlugin.withComponent(StaticListItemElement),
  BaseListItemContentPlugin.withComponent(ListItemContent),
]

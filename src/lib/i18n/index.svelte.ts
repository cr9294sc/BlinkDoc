import type { LocaleCode } from '$lib/types/document';
import { enMessages } from './en';
import { zhCnMessages, type MessageKey } from './zh-CN';

const CATALOG: Record<LocaleCode, Record<MessageKey, string>> = {
  'zh-CN': zhCnMessages,
  en: enMessages,
};

let activeLocale = $state<LocaleCode>(detectDefaultLocale());

function detectDefaultLocale(): LocaleCode {
  if (typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('zh')) {
    return 'zh-CN';
  }
  return 'en';
}

export function getLocale(): LocaleCode {
  return activeLocale;
}

export function setLocale(locale: LocaleCode): void {
  activeLocale = locale;
}

export function translate(key: MessageKey): string {
  return CATALOG[activeLocale][key];
}

export { translate as t };
export type { MessageKey };

export function getCodeMirrorPhrases(locale: LocaleCode): Record<string, string> {
  if (locale === 'zh-CN') {
    return {
      'Control character': '控制字符',
      'Selection deleted': '已删除选中内容',
      'Folded lines': '已折叠行',
      'Unfolded lines': '已展开行',
      to: '至',
      'folded code': '已折叠代码',
      unfold: '展开',
      'Fold line': '折叠行',
      'Unfold line': '展开行',
      'Go to line': '跳转到行',
      go: '跳转',
      Find: '查找',
      Replace: '替换',
      next: '下一个',
      previous: '上一个',
      all: '全部',
      'match case': '区分大小写',
      'by word': '全字匹配',
      regexp: '正则表达式',
      replace: '替换',
      'replace all': '全部替换',
      close: '关闭',
      'current match': '当前匹配',
      'replaced $ matches': '已替换 $ 处匹配',
      'replaced match on line $': '已替换第 $ 行的匹配',
      'on line': '位于第',
    };
  }
  return {};
}

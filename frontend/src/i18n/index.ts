import en from './en.json';

export type TranslationDict = typeof en;

const dictionaries: Record<'en', TranslationDict> = {
  en,
};

function getNestedValue(obj: unknown, path: string): string {
  const parts = path.split('.');
  let current: unknown = obj;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return path;
    }
  }
  return typeof current === 'string' ? current : path;
}

export function useTranslation(locale: 'en' = 'en') {
  const dict = dictionaries[locale];
  const t = (key: string): string => getNestedValue(dict, key);
  return { t, locale };
}

import { useEffect, useState } from 'react';
import { Tabs } from '../../components/Tabs.js';
import { Loading, PageHeader } from '../../components/ui.js';
import { useI18n } from '../../i18n/i18n.js';
import { useKeyboard } from '../../state/keyboard.js';
import { readPref, writePref } from '../../state/prefs.js';
import { LAYOUT_IDS, detectLayout, isLayoutId, layoutName } from './keys.js';
import type { LayoutId } from './keys.js';
import { Learn } from './Learn.js';
import type { LessonId } from './Learn.js';
import { Progress } from './ProgressView.js';
import { useTypingData } from './progress.js';
import type { TypingData } from './progress.js';
import { SpeedTest } from './SpeedTest.js';
import { WORD_LANGS, isWordLang } from './words.js';
import type { WordLang } from './words.js';

type Tab = 'learn' | 'test' | 'progress';
const LANG_LAYOUT: Partial<Record<string, LayoutId>> = { de: 'de', fr: 'fr', es: 'es', ru: 'ru' };

/** Ten-finger course, speed test and what both have shown so far. Works without a keyboard connected. */
export default function Typing() {
  const { t, locale } = useI18n();
  const { notify } = useKeyboard();
  const { data, change, clear } = useTypingData();
  // Ten fingers need real keys; on a phone the speed test comes first.
  const [touch] = useState(() => !matchMedia('(any-pointer: fine)').matches);
  const [tab, setTab] = useState<Tab>(touch ? 'test' : 'learn');
  const [first, setFirst] = useState<LessonId>();
  const [layout, setLayout] = useState<LayoutId | null>(() => {
    const saved = readPref('typing.layout');
    return isLayoutId(saved) ? saved : null;
  });
  const [lang, setLang] = useState<WordLang>(() => {
    const saved = readPref('typing.lang');
    const own = locale.slice(0, 2);
    return isWordLang(saved) ? saved : isWordLang(own) ? own : 'en';
  });

  useEffect(() => {
    if (layout) return;
    let active = true;
    void detectLayout().then((found) => {
      if (active) setLayout(found ?? LANG_LAYOUT[navigator.language.slice(0, 2)] ?? 'us');
    });
    return () => {
      active = false;
    };
  }, [layout]);

  const pickLang = (l: WordLang) => {
    setLang(l);
    writePref('typing.lang', l);
  };
  const pickLayout = (id: LayoutId) => {
    setLayout(id);
    writePref('typing.layout', id);
    // Cyrillic words need Cyrillic keys, and the other way round.
    if ((id === 'ru') !== (lang === 'ru')) pickLang(id === 'ru' ? 'ru' : 'en');
  };
  const save = (work: Promise<unknown>) =>
    void work.catch(() => notify({ kind: 'warn', title: t('typing.notSaved') }));

  return (
    <div className="page typing">
      <PageHeader
        title={t('nav.typing')}
        lead={t('typing.lead')}
        actions={
          layout && (
            <>
              <label className="inline-select">
                {t('typing.layout')}
                <select value={layout} onChange={(e) => pickLayout(e.target.value as LayoutId)}>
                  {LAYOUT_IDS.map((id) => (
                    <option key={id} value={id}>
                      {layoutName(id)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="inline-select">
                {t('typing.language')}
                <select
                  value={lang}
                  onChange={(e) => {
                    const l = e.target.value as WordLang;
                    pickLang(l);
                    if ((l === 'ru') !== (layout === 'ru')) {
                      const id = l === 'ru' ? 'ru' : 'us';
                      setLayout(id);
                      writePref('typing.layout', id);
                    }
                  }}
                >
                  {Object.entries(WORD_LANGS).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )
        }
      />
      <Tabs
        label={t('nav.typing')}
        value={tab}
        onChange={(x) => {
          setFirst(undefined);
          setTab(x);
        }}
        tabs={[
          ['learn', t('typing.tab.learn')],
          ['test', t('typing.tab.test')],
          ['progress', t('typing.tab.progress')],
        ]}
      />
      <div
        id={`panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`tab-${tab}`}
        className="stack-page"
      >
        {!data || !layout ? (
          <Loading />
        ) : tab === 'learn' ? (
          <>
            {touch && <p className="callout">{t('typing.touch')}</p>}
            <Learn
              key={`${layout}-${lang}`}
              layout={layout}
              lang={lang}
              data={data}
              first={first}
              change={(f: (d: TypingData) => TypingData) => save(change(f))}
              onLayout={pickLayout}
            />
          </>
        ) : tab === 'test' ? (
          <SpeedTest
            key={`${layout}-${lang}`}
            layout={layout}
            lang={lang}
            data={data}
            change={(f: (d: TypingData) => TypingData) => save(change(f))}
            onLayout={pickLayout}
            onPractise={() => {
              setFirst('weak');
              setTab('learn');
            }}
          />
        ) : (
          <Progress
            layout={layout}
            data={data}
            onTest={() => setTab('test')}
            onClear={() => save(clear())}
          />
        )}
      </div>
    </div>
  );
}

import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { TopBar } from '@/components/layout/TopBar';
import { Sidebar } from '@/components/layout/Sidebar';
import { LanguageProvider } from '@/state/LanguageContext';
import { ForYouPage } from './ForYouPage';
import { uiTranslations } from '@/lib/uiTranslations';

vi.mock('@/state/SessionContext', () => ({
  useSession: () => ({
    bootstrap: { features: { languages: ['en', 'hi', 'kn', 'ja'] } },
    user: null, role: 'public', authMode: 'none', logout: vi.fn()
  })
}));
vi.mock('@/state/IncidentContext', () => ({
  useIncident: () => ({
    incidents: [{ incident_key: 'flood', name: 'Test flood', data_mode: 'synthetic' }],
    incident: { incident_key: 'flood', name: 'Test flood', data_mode: 'synthetic' },
    select: vi.fn()
  })
}));
vi.mock('@/state/ToastContext', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('@/state/ReportContext', () => ({ useReport: () => ({ openReport: vi.fn() }) }));
vi.mock('@/components/layout/ThemeSwitch', () => ({ ThemeSwitch: () => null }));
vi.mock('@/components/layout/SignInDialog', () => ({ SignInDialog: () => null }));
vi.mock('@/hooks/usePublicView', () => ({
  usePublicView: () => ({ data: { incident: { name: 'Test flood' }, features: { max_places: 20 } }, error: null })
}));
vi.mock('@/hooks/usePinnedPlaces', () => ({ usePinnedPlaces: () => ({ pins: [], atLimit: false, pin: vi.fn(), unpin: vi.fn() }) }));
vi.mock('@/hooks/usePlaceAlerts', () => ({ usePlaceAlerts: () => ({ alerts: [], dismiss: vi.fn() }) }));
// Child panels have their own API calls; this test exercises the selector and shared dashboard copy.
vi.mock('./AskPanel', () => ({ AskPanel: () => null }));
vi.mock('./ChangesPanel', () => ({ ChangesPanel: () => null }));
vi.mock('./CheckerPanel', () => ({ CheckerPanel: () => null }));
vi.mock('./ExplainDialog', () => ({ ExplainDialog: () => null }));
vi.mock('./LocationPanel', () => ({ LocationPanel: () => null }));
vi.mock('./MyPlacesPanel', () => ({ MyPlacesPanel: () => null }));
vi.mock('./RoutePanel', () => ({ RoutePanel: () => null }));
vi.mock('./ShareCardDialog', () => ({ ShareCardDialog: () => null }));
vi.mock('./SilencePanel', () => ({ SilencePanel: () => null }));

describe('dashboard language selector', () => {
  it('changes navigation, heading and action text for every advertised locale', () => {
    render(<MemoryRouter initialEntries={['/for-you']}><LanguageProvider><TopBar /><Sidebar /><ForYouPage /></LanguageProvider></MemoryRouter>);
    const selector = screen.getByRole('combobox', { name: 'Language' });
    expect(screen.getByText('Incident updates and your places')).toBeTruthy();
    for (const [code, heading, action, nav] of ([
      ['hi', 'घटना के अपडेट और आपके स्थान', 'अवलोकन साझा करें', 'स्थिति का अवलोकन'],
      ['kn', 'ಘಟನೆಯ ನವೀಕರಣಗಳು ಮತ್ತು ನಿಮ್ಮ ಸ್ಥಳಗಳು', 'ಗಮನಿಸಿದುದನ್ನು ಹಂಚಿಕೊಳ್ಳಿ', 'ಪರಿಸ್ಥಿತಿಯ ಅವಲೋಕನ'],
      ['ja', '災害の更新とあなたの場所', '観察を共有', '状況の概要'],
      ['en', 'Incident updates and your places', 'Share an observation', 'Situation overview']
    ] as const)) {
      fireEvent.change(selector, { target: { value: code } });
      expect(screen.getByText(heading)).toBeTruthy();
      expect(screen.getByRole('button', { name: action })).toBeTruthy();
      expect(screen.getByRole('link', { name: nav })).toBeTruthy();
      expect(document.documentElement.lang).toBe(code);
    }
  });

  it('has a translation for every UI key in each locale', () => {
    const keys = Object.keys(uiTranslations.hi);
    expect(Object.keys(uiTranslations.kn).sort()).toEqual([...keys].sort());
    expect(Object.keys(uiTranslations.ja).sort()).toEqual([...keys].sort());
    for (const language of ['hi', 'kn', 'ja'] as const) {
      for (const key of keys) expect(uiTranslations[language][key as keyof typeof uiTranslations.hi]).not.toBe(key);
    }
  });
});

export type ThemeMode = 'day' | 'night';

export type SettingsState = {
  provider: 'OpenAI' | 'Anthropic' | 'Local';
  model: 'GPT-4o' | 'Claude 3.5' | 'Custom';
  temperature: number;
  maxTokens: number;
  permissions: {
    screen: boolean;
    microphone: boolean;
    camera: boolean;
  };
  safetyConfirm: boolean;
  theme: ThemeMode;
  hudIntensity: number;
  inkIntensity: number;
  reduceMotion: boolean;
  hotkeys: {
    openAssistant: string;
    startVoice: string;
    toggleHalo: string;
  };
};

export const defaultSettings: SettingsState = {
  provider: 'OpenAI',
  model: 'GPT-4o',
  temperature: 0.4,
  maxTokens: 1024,
  permissions: {
    screen: true,
    microphone: false,
    camera: false,
  },
  safetyConfirm: true,
  theme: 'day',
  hudIntensity: 70,
  inkIntensity: 40,
  reduceMotion: false,
  hotkeys: {
    openAssistant: 'Ctrl + Space',
    startVoice: 'Ctrl + Shift + V',
    toggleHalo: 'Alt + H',
  },
};

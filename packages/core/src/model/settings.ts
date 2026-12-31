/**
 * System settings. Every field is optional because each firmware supports a different subset;
 * the driver's capabilities describe which ones apply. Unknown fields are preserved in `extra`.
 */
export interface SystemSettings {
  /** Value of the selected sleep-time option in the driver’s schema. */
  sleepTime?: number;
  /** Index into the driver's key-response (debounce) option list. */
  keyResponseTime?: number;
  /** Win/Mac layout switch state as tracked by firmware. */
  fnSwitch?: number;
  disableWinKey?: boolean;
  disableAltTab?: boolean;
  disableAltF4?: boolean;
  gameMode?: boolean;
  /** Every key pressed at once counts; off: six at a time, for old computers and BIOS menus. */
  nKeyRollover?: boolean;
  /** W A S D and the arrow keys trade places. */
  swapArrows?: boolean;
  pollingRateHz?: number;
  extra?: Record<string, number>;
}

export interface SettingOption {
  value: number;
  label: string;
}

export interface SettingsSchema {
  sleepTime?: SettingOption[];
  keyResponseTime?: SettingOption[];
  pollingRateHz?: SettingOption[];
  /** Where the keyboard itself has a Windows and a Mac mode; values as in `fnSwitch`. */
  fnSwitch?: SettingOption[];
}

export const WIN_MAC: SettingOption[] = [
  { value: 0, label: 'Windows' },
  { value: 1, label: 'Mac' },
];

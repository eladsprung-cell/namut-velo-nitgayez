export const POWERUPS = ['shakshuka', 'milner', 'protekzia', 'emun', 'avera', 'boring'] as const;
export type PowerType = (typeof POWERUPS)[number];

/** Icons shown in the HUD timers. */
export const POWER_ICONS: Record<PowerType, string> = {
  shakshuka: '🍳',
  milner: '⏱️',
  protekzia: '🛹',
  emun: '🤝',
  avera: '🧲',
  boring: '😴',
};

export type NotificationEvent = 'runSucceeded' | 'runPartial' | 'runFailed' | 'robotIncident' | 'published';

// Emails go only to the addresses an admin set on the Notifications page, nobody by default.
export const RECIPIENT_COLUMN = {
  runSucceeded: 'onSuccess',
  runPartial: 'onPartial',
  runFailed: 'onFailure',
  robotIncident: 'onFailure',
  published: 'onPointProd',
} as const satisfies Record<NotificationEvent, string>;

// A robot that crashed or whose machine is off cannot report anything itself: the API watches for that.
// Keep this in line with the Windows scheduled task (hourly, 10:00-20:00, business time zone).
export const ROBOT_WATCH = {
  /** A run still not finished after this long is considered dead. */
  maxRunMinutes: 60,
  /** Alert when no run has started for this long (one missed hourly run plus a margin)... */
  maxSilenceMinutes: 90,
  /** ...between these hours. The end leaves time to notice that the last run was missed. */
  from: '10:00',
  to: '21:00',
  /** How often the API checks. */
  checkEveryMinutes: 5,
};

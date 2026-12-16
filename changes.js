// What changed in each release, newest first. Add an entry at the top with every release.
// v: phone app version, or 'Dashboard' for dashboard-only updates (no app update needed).
// items: [kind, text], kind = 'new' | 'fix' | 'changed'.
const CHANGES = [
  { v: '1.10.0', date: '2026-12-16', items: [
    ['changed', 'Check in and check out need a GPS location, for office and field staff. Nothing is recorded without one.'],
    ['new', 'If location (GPS) is off when you tap Check in or Check out, the phone asks you to turn it on and then carries on by itself.'],
    ['new', 'If location permission is missing, the phone asks for it first.'],
  ] },
  { v: 'Dashboard', date: '2026-12-16', items: [
    ['new', 'Live map: choose All staff, Office staff or Field staff to show only that group. The choice is remembered in this browser.'],
  ] },
  { v: '1.9.0', date: '2026-12-15', items: [
    ['new', 'Field phones keep a diagnostics log (app kills and why, deep sleep, battery saver, late locations, uploads). Admins read it on Staff → Diagnostics.'],
    ['new', 'About → Diagnostics on field phones: shows what may block location sharing, and "Send log now".'],
    ['fix', 'When the phone puts location updates to sleep while standing still, an alarm wakes it for a reading, so fewer 15-minute readings are missed.'],
    ['new', 'vivo and iQOO phones: a setup step to allow high background power use.'],
  ] },
  { v: '1.8.1', date: '2026-12-15', items: [
    ['changed', 'Check out opens at 5 PM, instead of 1 hour after check-in. Staff who leave earlier: the office records it with Change on the Attendance page.'],
  ] },
  { v: '1.8.0', date: '2026-12-14', items: [
    ['new', 'Field staff hear check-in and check-out reminders at 80% volume, whatever the phone volume (not on silent or Do Not Disturb).'],
    ['new', 'While travelling above 10 km/h, field staff locations are recorded every minute and sent every 3 minutes; every 15 minutes otherwise.'],
    ['new', 'The phone asks field staff to allow "Physical activity", so it notices travel quickly.'],
    ['fix', 'Travel detection no longer depends on the clock inside each GPS reading.'],
  ] },
  { v: 'Dashboard', date: '2026-12-14', items: [
    ['new', 'Staff page shows the latest app version and how many phones have not updated yet.'],
    ['new', 'About shows this list of changes.'],
    ['new', 'FAQ screen for admins: common questions with a search box.'],
  ] },
  { v: '1.7.3', date: '2026-12-14', items: [
    ['new', 'Reminders beep like a barcode scanner: rising for check-in, falling for check-out, a low buzz for "On leave today?".'],
    ['new', 'About → Reminder sounds: play each sound and open the sound settings.'],
  ] },
  { v: 'Dashboard', date: '2026-12-10', items: [
    ['new', 'Attendance shows the place name of each check-in and check-out, linked to the exact spot on the map ("Office" at the office).'],
    ['fix', 'View-only accounts no longer see "false" in the attendance table.'],
  ] },
  { v: '1.7.2', date: '2026-12-10', items: [
    ['new', 'Phones report their app and Android version; the Staff page shows them.'],
  ] },
  { v: '1.7.1', date: '2026-12-09', items: [
    ['new', 'Check-out reminders at 5:30 PM and 5:35 PM, showing hours worked.'],
  ] },
  { v: '1.7.0', date: '2026-12-09', items: [
    ['changed', 'No more automatic check-in or check-out: staff tap the button.'],
    ['new', 'Office staff check in at the office, or as work from home (WFH).'],
    ['new', 'Field staff are tracked from their check-in to their check-out, from anywhere (field duty).'],
    ['new', 'Check-in and check-out reminders; after an hour without a check-in, the phone asks "On leave today?".'],
  ] },
  { v: 'Dashboard', date: '2026-12-09', items: [
    ['new', 'Light and dark mode toggle.'],
  ] },
  { v: '1.6.0', date: '2026-12-09', items: [
    ['new', 'Phones announce new versions and update with one tap.'],
    ['fix', 'The app now hears when an update has been installed.'],
  ] },
  { v: '1.5.0', date: '2026-12-09', items: [
    ['new', 'Absent from 15 minutes after start until a late check-in.'],
    ['new', 'Half day (under 4 hours, or marked by the office), planned and unplanned leave.'],
    ['new', 'Staff request leave from the phone calendar; admins approve it on the Staff page.'],
  ] },
  { v: '1.4.2', date: '2026-12-09', items: [
    ['changed', 'One centred Check in / Check out button; check-out opens after 1 hour.'],
    ['new', 'The button counts down to 8 hours worked.'],
  ] },
  { v: '1.4.1', date: '2026-12-09', items: [
    ['changed', 'Only field staff see the customer list on the phone.'],
  ] },
  { v: '1.4.0', date: '2026-12-09', items: [
    ['new', 'The office can check staff out early and mark leave.'],
    ['new', 'Alert when a field phone sends no location for an hour.'],
    ['changed', 'Field staff tracked every 15 minutes; office staff located only at check-in and check-out.'],
    ['new', 'Monthly attendance CSV with one column per day.'],
  ] },
  { v: 'Dashboard', date: '2026-12-09', items: [
    ['new', 'Live map pins show employee names.'],
    ['new', 'Dashboard accounts: admin or view only.'],
    ['changed', 'Location history kept for 31 days.'],
  ] },
  { v: '1.3.0', date: '2026-12-08', items: [['new', 'Holiday calendar in the app.']] },
  { v: '1.2.0', date: '2026-12-08', items: [['new', 'About page with version and support contact.']] },
  { v: '1.1.0', date: '2026-12-08', items: [['new', 'Light and dark mode in the app.']] },
  { v: '1.0.1', date: '2026-12-08', items: [['fix', 'Status bar icons readable in dark mode.']] },
  { v: '1.0', date: '2026-12-08', items: [['new', 'First version: attendance, customers and GPS form in one app.']] },
];

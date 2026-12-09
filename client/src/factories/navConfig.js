import {
  BadgeCheck, BookOpen, CalendarCheck, CalendarOff, Clock, ChartNoAxesCombined, ClipboardList, FileText, School, Settings, Users,
} from 'lucide-react';

/** One place that describes the sidebar, the mobile menu and the Ctrl+K palette. */
export const NAV_ITEMS = {
  Notices: { to: '/app/notices', icon: FileText },
  'My class': { to: '/app/class', icon: School },
  'Marks & performance': { to: '/app/marks', icon: ChartNoAxesCombined },
  'Report cards': { to: '/app/report-cards', icon: FileText },
  'Year rollover': { to: '/app/rollover', icon: School },
  'Files & tasks': { to: '/app/files', icon: ClipboardList },
  Attendance: { to: '/app/attendance', icon: CalendarCheck },
  Timetable: { to: '/app/timetable', icon: Clock },
  Leave: { to: '/app/leave', icon: CalendarOff },
  People: { to: '/app/users', icon: Users },
  'Classes & sections': { to: '/app/classes', icon: BookOpen },
  Subjects: { to: '/app/subjects', icon: BookOpen },
  'Teacher assignments': { to: '/app/assignments', icon: Users },
  Permissions: { to: '/app/permissions', icon: Settings },
  Approvals: { to: '/app/approvals', icon: BadgeCheck },
};

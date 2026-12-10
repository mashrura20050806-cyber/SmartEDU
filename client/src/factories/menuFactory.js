const modulesByLabel = {
  Notices: 'NOTICE',
  'My class': 'CLASSES',
  'Marks & performance': 'MARKS',
  'Report cards': 'MARKS',
  'Year rollover': 'CLASSES',
  'Files & tasks': 'FILES',
  Attendance: 'ATTENDANCE',
  Timetable: 'TIMETABLE',
  Leave: 'LEAVE',
  People: 'USERS',
  'Classes & sections': 'CLASSES',
  Subjects: 'SUBJECTS',
  'Teacher assignments': 'ASSIGNMENTS',
  Permissions: 'RBAC',
};

export default function menuFactory(_role, permissions = {}) {
  return Object.entries(modulesByLabel)
    .filter(([label, module]) => (
      label === 'Permissions' || label === 'Year rollover'
        ? _role === 'ADMIN'
        : label === 'People'
          // Students never get a directory of other people, whatever the permission table says.
          ? _role !== 'STUDENT' && permissions[module]?.canView === true
          : permissions[module]?.canView === true
    ))
    .map(([label]) => label);
}

import { useState } from 'react';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { MyStaffAttendance, StaffRoster } from './StaffAttendance.jsx';
import StudentAttendance from './StudentAttendance.jsx';
import TakeAttendance from './TakeAttendance.jsx';

export default function AttendancePage() {
  const { user } = useAuth();
  const [tab, setTab] = useState('classes');
  useDocumentTitle('Attendance');

  if (user?.role === 'STUDENT') {
    return (
      <section className="dashboard-page">
        <div className="welcome-row"><div><div className="page-kicker">ATTENDANCE</div><h1>My attendance</h1><p className="welcome-subtitle">Your days present, absent and late.</p></div></div>
        <StudentAttendance />
      </section>
    );
  }

  const tabs = [
    ['classes', 'Student attendance'],
    ['me', 'My check-in'],
    ...(['ADMIN', 'PRINCIPAL'].includes(user?.role) ? [['staff', 'Staff']] : []),
  ];

  return (
    <section className="dashboard-page">
      <div className="welcome-row"><div><div className="page-kicker">ATTENDANCE</div><h1>Attendance</h1><p className="welcome-subtitle">Take class attendance, check yourself in, and keep an eye on trends.</p></div></div>
      <div className="filter-tabs filter-tabs-lg" role="tablist">
        {tabs.map(([key, label]) => <button type="button" role="tab" key={key} aria-selected={tab === key} className={tab === key ? 'is-active' : ''} onClick={() => setTab(key)}>{label}</button>)}
      </div>
      {tab === 'classes' && <TakeAttendance />}
      {tab === 'me' && <MyStaffAttendance />}
      {tab === 'staff' && <StaffRoster />}
    </section>
  );
}

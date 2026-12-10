import { BookOpen, Pencil, School, UserRound, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import ClassInfoApi from '../../api/classInfo.api.js';
import ClassInfoEditor from '../../components/classes/ClassInfoEditor.jsx';
import ClassProgressPanel from '../../components/classes/ClassProgressPanel.jsx';
import TeacherCard from '../../components/classes/TeacherCard.jsx';
import PermissionGate from '../../components/common/PermissionGate.jsx';
import Button from '../../components/ui/Button.jsx';
import CapsuleCard from '../../components/ui/CapsuleCard.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import Select from '../../components/ui/Select.jsx';
import Spinner from '../../components/ui/Spinner.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useLocalStorage } from '../../hooks/useLocalStorage.js';
import { CLASS_INFO_FIELDS, ROLES } from '../../utils/constants.js';

const sectionLabel = (section) => `${section.schoolClass.name} · ${section.name}`;

/**
 * "My class": who teaches the section, the class information the class teacher keeps, and (for staff)
 * how each student is progressing. Students see their own section; staff pick from the sections they may see.
 */
export default function MyClassPage() {
  const { user } = useAuth();
  const isStudent = user?.role === ROLES.STUDENT;
  useDocumentTitle('My class');

  const [sections, setSections] = useState([]);
  const [storedId, setStoredId] = useLocalStorage('smartedu:class:section', '');
  const [overview, setOverview] = useState(null);
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [empty, setEmpty] = useState('');

  const sectionId = isStudent ? null : (sections.find((section) => section.id === storedId) || sections[0])?.id;

  useEffect(() => {
    let active = true;
    (isStudent ? Promise.resolve(null) : ClassInfoApi.sections())
      .then((result) => {
        if (!active) return;
        if (result) {
          setSections(result.sections);
          if (!result.sections.length) { setEmpty('You have not been assigned to any class or section yet.'); setLoading(false); }
        }
      })
      .catch((loadError) => { if (active) { setError(loadError.message); setLoading(false); } });
    return () => { active = false; };
  }, [isStudent]);

  useEffect(() => {
    if (!isStudent && !sectionId) return undefined;
    let active = true;
    setLoading(true);
    setEditing(false);
    (isStudent ? ClassInfoApi.mine() : ClassInfoApi.overview(sectionId))
      .then((result) => { if (active) { setOverview(result); setError(''); } })
      .catch((loadError) => {
        if (!active) return;
        if (loadError.status === 404) setEmpty(loadError.message);
        else setError(loadError.message);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [isStudent, sectionId]);

  const header = (
    <div className="welcome-row">
      <div>
        <div className="page-kicker">YOUR CLASS</div>
        <h1>My class</h1>
        <p className="welcome-subtitle">
          {isStudent ? 'Your teachers and the information shared with your class.' : 'Teachers, class information and student progress for your sections.'}
        </p>
      </div>
      {!isStudent && sections.length > 1 && (
        <Select
          label="Section"
          value={sectionId || ''}
          options={sections.map((section) => ({ value: section.id, label: sectionLabel(section) }))}
          onChange={(event) => setStoredId(event.target.value)}
        />
      )}
    </div>
  );

  if (loading && !overview && !empty) return <section className="dashboard-page">{header}<Spinner label="Loading your class…" /></section>;
  if (empty && !overview) {
    return <section className="dashboard-page">{header}<EmptyState icon={School} title="No class to show yet">{empty}</EmptyState></section>;
  }

  const { schoolClass, section, classTeacher, subjectTeachers, info, studentCount, canEdit } = overview || {};
  const hasInfo = overview && CLASS_INFO_FIELDS.some(({ key }) => info[key]);

  return (
    <section className="dashboard-page">
      {header}
      {error && <div className="form-error" role="alert">{error}</div>}
      {overview && (
        <>
          <div className="capsule-grid">
            <CapsuleCard icon={School} label="Class" value={schoolClass.name} hint={`Section ${section.name} · ${schoolClass.academicYear}`} />
            <CapsuleCard icon={UserRound} label="Class teacher" value={classTeacher?.name || 'Not assigned'} hint={classTeacher ? 'Your first point of contact' : 'The administrator can assign one'} />
            <CapsuleCard icon={Users} label="Students" value={studentCount} hint="Active in this section" />
            <CapsuleCard icon={BookOpen} label="Subjects" value={subjectTeachers.length} hint="Taught to this class" />
          </div>

          <h2 className="topic-title">Your teachers</h2>
          <div className="teacher-grid">
            {classTeacher && <TeacherCard teacher={classTeacher} caption="Class teacher" />}
            {subjectTeachers.flatMap(({ subject, teachers }) => (teachers.length
              ? teachers.map((teacher) => <TeacherCard key={`${subject.id}-${teacher.id}`} teacher={teacher} caption={`${subject.name} teacher`} />)
              : [<article className="teacher-card teacher-card-empty" key={subject.id}><div><strong>{subject.name}</strong><small>No teacher assigned yet</small></div></article>]))}
          </div>

          <div className="section-heading-row">
            <h2 className="topic-title">Class information</h2>
            {canEdit && !editing && <Button variant="secondary" icon={Pencil} onClick={() => setEditing(true)}>Edit</Button>}
          </div>
          {editing ? (
            <ClassInfoEditor
              sectionId={section.id}
              info={info}
              onCancel={() => setEditing(false)}
              onSaved={(saved) => { setOverview({ ...overview, info: saved }); setEditing(false); }}
            />
          ) : hasInfo ? (
            <div className="info-grid">
              {CLASS_INFO_FIELDS.filter(({ key }) => info[key]).map(({ key, label }) => (
                <article className="info-block" key={key}><h3>{label}</h3><p>{info[key]}</p></article>
              ))}
              {info.updatedAt && <p className="info-updated">Updated {new Date(info.updatedAt).toLocaleDateString()}{info.updatedBy ? ` by ${info.updatedBy.name}` : ''}</p>}
            </div>
          ) : (
            <EmptyState icon={BookOpen} title="Nothing shared yet">
              {canEdit ? 'Add the class routine, syllabus and exam notes so students know what to expect.' : 'Your class teacher has not added class information yet.'}
            </EmptyState>
          )}

          <PermissionGate module="MARKS" roles={[ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.TEACHER, ROLES.CLASS_TEACHER]}>
            <ClassProgressPanel sectionId={section.id} />
          </PermissionGate>
        </>
      )}
    </section>
  );
}

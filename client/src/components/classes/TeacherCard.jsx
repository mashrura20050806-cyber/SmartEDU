import { Mail, Phone } from 'lucide-react';

/** One teacher: initial, name, role line and tap-to-contact links. */
export default function TeacherCard({ teacher, caption }) {
  return (
    <article className="teacher-card">
      <div className="avatar" aria-hidden="true">{teacher.name.charAt(0).toUpperCase()}</div>
      <div className="teacher-card-copy">
        <strong>{teacher.name}</strong>
        {caption && <small>{caption}</small>}
        <div className="teacher-contact">
          {teacher.email && <a href={`mailto:${teacher.email}`}><Mail size={13} aria-hidden="true" /> {teacher.email}</a>}
          {teacher.phone && <a href={`tel:${teacher.phone}`}><Phone size={13} aria-hidden="true" /> {teacher.phone}</a>}
        </div>
      </div>
    </article>
  );
}

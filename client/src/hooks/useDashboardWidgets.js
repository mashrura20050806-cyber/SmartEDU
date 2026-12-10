import { useEffect, useState } from 'react';
import ClassApi from '../api/class.api.js';
import FileApi from '../api/file.api.js';
import MarksApi from '../api/marks.api.js';
import NoticeApi from '../api/notice.api.js';
import { useAuth } from './useAuth.js';
import { useCan } from './useCan.js';

/**
 * Shared "academic overview" data loader for the dashboard pages.
 * Pulled out of DashboardPage.jsx so the six per-role dashboards
 * (StudentDashboard, TeacherDashboard, etc.) don't each duplicate
 * the same fetch/permission-gating logic.
 */
export function useDashboardWidgets() {
  const { user } = useAuth();
  const canViewNotices = useCan('NOTICE');
  const canViewFiles = useCan('FILES');
  const canViewMarks = useCan('MARKS');
  const canViewClasses = useCan('CLASSES');
  const [data, setData] = useState({ notices: [], tasks: [], marks: [], exams: [], classes: [] });
  const [errors, setErrors] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const requests = [];
    if (canViewNotices) requests.push(['notices', NoticeApi.list()]);
    if (canViewFiles) requests.push(['tasks', FileApi.list('TASK')]);
    if (canViewMarks) {
      requests.push(user?.role === 'STUDENT'
        ? ['marks', MarksApi.mine()]
        : ['exams', MarksApi.listExams()]);
    }
    if (canViewClasses) requests.push(['classes', ClassApi.list()]);
    let active = true;
    Promise.all(requests.map(async ([key, request]) => {
      try {
        const result = await request;
        return { key, value: key === 'tasks' ? result.files : result[key] };
      } catch (error) {
        return { key, error: error.message };
      }
    })).then((results) => {
      if (!active) return;
      const nextData = { notices: [], tasks: [], marks: [], exams: [], classes: [] };
      const nextErrors = [];
      for (const result of results) {
        if (result.error) nextErrors.push(result.error);
        else nextData[result.key] = Array.isArray(result.value) ? result.value : [];
      }
      setData(nextData);
      setErrors(nextErrors);
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [canViewClasses, canViewFiles, canViewMarks, canViewNotices, user?.role]);

  return { user, data, errors, loading, canViewNotices, canViewFiles, canViewMarks, canViewClasses };
}

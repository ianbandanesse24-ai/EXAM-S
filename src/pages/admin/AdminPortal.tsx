import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ClipboardList,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  Plus,
  Printer,
  Server,
  Settings,
  Trash2,
  Upload,
  Users,
  Layers,
} from 'lucide-react';
import { AppShell, type NavItem } from '../../components/AppShell';
import { ConfirmModal, EmptyState, Modal, StatCard, StatusLabel, TableSkeleton } from '../../components/UI';
import { SystemStatusPage } from './SystemStatusPage';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { exportToCsv, exportToExcelXls, parseCsvText } from '../../lib/csvExcel';
import { dataService } from '../../lib/dataService';
import type {
  ClassStudent,
  Exam,
  ExamSession,
  Profile,
  School,
  SchoolClass,
  Subject,
  TeacherAssignment,
  Violation,
} from '../../types/database';

const NAV_ITEMS: NavItem[] = [
  { id: 'dash', label: 'Dashboard', path: '/admin/dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: 'teachers', label: 'Guru', path: '/admin/guru', icon: <Users className="w-4 h-4" /> },
  { id: 'students', label: 'Siswa', path: '/admin/siswa', icon: <GraduationCap className="w-4 h-4" /> },
  { id: 'classes', label: 'Kelas & Mapel', path: '/admin/kelas', icon: <Layers className="w-4 h-4" /> },
  { id: 'reports', label: 'Ujian & Laporan', path: '/admin/laporan', icon: <ClipboardList className="w-4 h-4" /> },
  { id: 'settings', label: 'Kebijakan', path: '/admin/pengaturan', icon: <Settings className="w-4 h-4" /> },
  { id: 'status', label: 'Status Sistem', path: '/status', icon: <Server className="w-4 h-4" /> },
];

export const AdminPortal: React.FC<{
  currentPath: string;
  onNavigate: (path: string) => void;
}> = ({ currentPath, onNavigate }) => {
  const { profile, refreshSchool } = useAuth();
  const { showToast } = useToast();
  const schoolId = profile?.school_id || '';

  const [loading, setLoading] = useState(true);
  const [school, setSchool] = useState<School | null>(null);
  const [teachers, setTeachers] = useState<Profile[]>([]);
  const [students, setStudents] = useState<Profile[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [assignments, setAssignments] = useState<TeacherAssignment[]>([]);
  const [classStudents, setClassStudents] = useState<ClassStudent[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [sessions, setSessions] = useState<ExamSession[]>([]);
  const [violations, setViolations] = useState<Violation[]>([]);

  // Tab di halaman Kelas & Mapel
  const [academicTab, setAcademicTab] = useState<'classes' | 'subjects' | 'assignments'>('classes');

  // Modals User (Guru / Siswa)
  const [userModal, setUserModal] = useState<{ open: boolean; role: 'teacher' | 'student'; editing: Profile | null }>({
    open: false,
    role: 'teacher',
    editing: null,
  });
  const [userForm, setUserForm] = useState({ full_name: '', email: '', identifier: '', password: '', class_id: '' });

  // Reset Password
  const [resetTarget, setResetTarget] = useState<Profile | null>(null);
  const [newPass, setNewPass] = useState('');

  // Modal Kelas, Mapel, Penugasan
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [classForm, setClassForm] = useState({ name: '', grade_level: 'XII', academic_year: '2026/2027' });

  const [subjModalOpen, setSubjModalOpen] = useState(false);
  const [subjForm, setSubjForm] = useState({ code: '', name: '' });

  const [assignForm, setAssignForm] = useState({ teacher_id: '', class_id: '', subject_id: '' });

  // Dialog Konfirmasi Hapus Data Destruktif
  const [deleteConfirm, setDeleteConfirm] = useState<{
    open: boolean;
    title: string;
    message: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const loadData = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    try {
      const data = await dataService.getSchoolWorkspaceData(schoolId);
      setSchool(data.school);
      setTeachers(data.teachers);
      setStudents(data.students);
      setClasses(data.classes);
      setSubjects(data.subjects);
      setAssignments(data.assignments);
      setClassStudents(data.classStudents);
      setExams(data.exams);
      setSessions(data.sessions);
      setViolations(data.violations);
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [schoolId, showToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const studentClassMap = useMemo(() => {
    const map = new Map<string, SchoolClass>();
    classStudents.forEach((cs) => {
      const c = classes.find((cl) => cl.id === cs.class_id);
      if (c) map.set(cs.student_id, c);
    });
    return map;
  }, [classStudents, classes]);

  const openCreateUser = (role: 'teacher' | 'student') => {
    setUserModal({ open: true, role, editing: null });
    setUserForm({ full_name: '', email: '', identifier: '', password: '', class_id: classes[0]?.id || '' });
  };

  const openEditUser = (role: 'teacher' | 'student', p: Profile) => {
    const currentClass = studentClassMap.get(p.id);
    setUserModal({ open: true, role, editing: p });
    setUserForm({
      full_name: p.full_name,
      email: p.email,
      identifier: p.identifier,
      password: '',
      class_id: currentClass?.id || '',
    });
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;

    if (!userForm.full_name.trim()) {
      showToast('Nama lengkap wajib diisi.', 'warning');
      return;
    }
    if (!userForm.identifier.trim()) {
      showToast(`${userModal.role === 'teacher' ? 'NIP' : 'NIS'} wajib diisi.`, 'warning');
      return;
    }
    if (userModal.role === 'teacher' && (!userForm.email.trim() || !userForm.email.includes('@'))) {
      showToast('Alamat email guru tidak valid.', 'warning');
      return;
    }
    if (!userModal.editing && userForm.password.length < 6) {
      showToast('Kata sandi minimal 6 karakter.', 'warning');
      return;
    }

    try {
      if (userModal.editing) {
        await dataService.updateProfileBasic(userModal.editing.id, {
          full_name: userForm.full_name,
          identifier: userForm.identifier,
          ...(userModal.role === 'teacher' ? { email: userForm.email } : {}),
        });
        if (userModal.role === 'student') {
          await dataService.setStudentClass(schoolId, userModal.editing.id, userForm.class_id);
        }
        showToast('Data akun diperbarui.', 'success');
      } else {
        await dataService.createAccount(
          {
            role: userModal.role,
            school_id: schoolId,
            full_name: userForm.full_name,
            email: userModal.role === 'teacher' ? userForm.email : undefined,
            identifier: userForm.identifier,
            password: userForm.password,
            class_id: userModal.role === 'student' ? userForm.class_id : undefined,
          },
          profile
        );
        showToast(`${userModal.role === 'teacher' ? 'Guru' : 'Siswa'} berhasil ditambahkan.`, 'success');
      }
      setUserModal((m) => ({ ...m, open: false }));
      await loadData();
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>, role: 'teacher' | 'student') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !profile) return;

    try {
      const text = await file.text();
      const rows = parseCsvText(text);
      if (rows.length === 0) {
        showToast('File CSV kosong atau format header tidak sesuai.', 'warning');
        return;
      }

      const payload = rows.map((r) => {
        if (role === 'student') {
          const className = (r.kelas || r.class || '').trim().toLowerCase();
          const matchedClass = classes.find((c) => c.name.toLowerCase() === className);
          return {
            role: 'student' as const,
            school_id: schoolId,
            full_name: r.nama || r.full_name || 'Siswa Baru',
            identifier: r.nis || r.identifier || '',
            password: r.password || 'SiswaPass123!',
            class_id: matchedClass?.id || classes[0]?.id,
          };
        }
        return {
          role: 'teacher' as const,
          school_id: schoolId,
          full_name: r.nama || r.full_name || 'Guru Baru',
          email: r.email || '',
          identifier: r.nip || r.identifier || '',
          password: r.password || 'GuruPass123!',
        };
      });

      const res = await dataService.bulkImportAccounts(payload, profile);
      showToast(`Import selesai: ${res.success} berhasil, ${res.failed} gagal.`, res.failed > 0 ? 'warning' : 'success');
      await loadData();
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await dataService.upsertClass({ school_id: schoolId, ...classForm });
      showToast('Kelas ditambahkan.', 'success');
      setClassModalOpen(false);
      setClassForm({ name: '', grade_level: 'XII', academic_year: '2026/2027' });
      await loadData();
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleSaveSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await dataService.upsertSubject({ school_id: schoolId, ...subjForm });
      showToast('Mata pelajaran ditambahkan.', 'success');
      setSubjModalOpen(false);
      setSubjForm({ code: '', name: '' });
      await loadData();
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleAddAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignForm.teacher_id || !assignForm.class_id || !assignForm.subject_id) return;
    try {
      await dataService.addTeacherAssignment({ school_id: schoolId, ...assignForm });
      showToast('Guru pengampu berhasil ditugaskan.', 'success');
      await loadData();
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!school) return;
    try {
      await dataService.updateSchoolPolicy(school.id, {
        default_violation_limit: Number(school.default_violation_limit),
        require_fullscreen: school.require_fullscreen,
        enable_watermark: school.enable_watermark,
      });
      refreshSchool(school);
      showToast('Kebijakan anti-nyontek sekolah disimpan.', 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleExportSchoolReport = () => {
    const headers = ['Ujian', 'Siswa', 'NIS', 'Status', 'Nilai Akhir', 'Pelanggaran'];
    const rows = sessions.map((s) => {
      const ex = exams.find((e) => e.id === s.exam_id);
      const st = students.find((u) => u.id === s.student_id);
      return [
        ex?.title || '-',
        st?.full_name || '-',
        st?.identifier || '-',
        s.status,
        s.total_score,
        s.violation_count,
      ];
    });
    exportToExcelXls(`rekap-sekolah-${school?.code || 'exams'}`, 'Rekap Nilai', headers, rows);
    showToast('Rekap nilai berhasil diekspor ke Excel.', 'success');
  };

  const copySchoolLoginLink = async (code?: string) => {
    if (!code) return;
    const link = `${window.location.origin}/login?sekolah=${encodeURIComponent(code)}`;
    try {
      await navigator.clipboard.writeText(link);
      showToast(`Tautan login khusus ${code} disalin ke clipboard.`, 'success');
    } catch {
      showToast(`Tautan login: ${link}`, 'info');
    }
  };

  const pageTitle =
    currentPath.startsWith('/status')
      ? 'Status Sistem'
      : NAV_ITEMS.find((n) => currentPath.startsWith(n.path))?.label || 'Dashboard Admin Sekolah';

  return (
    <AppShell
      navItems={NAV_ITEMS}
      currentPath={currentPath}
      onNavigate={onNavigate}
      pageTitle={pageTitle}
    >
      {loading ? (
        <TableSkeleton rows={5} />
      ) : currentPath.startsWith('/status') ? (
        <SystemStatusPage onNavigate={onNavigate} />
      ) : currentPath.startsWith('/admin/guru') ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => exportToCsv('template-import-guru', ['nama', 'email', 'nip', 'password'], [['Ahmad Fauzi, M.Pd', 'ahmad@sman1.sch.id', '19870101', 'GuruPass123!']])}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Download className="w-4 h-4" />
                <span>Unduh Template CSV</span>
              </button>
              <label className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>Import CSV/Excel</span>
                <input type="file" accept=".csv,.txt" onChange={(e) => handleImportCsv(e, 'teacher')} className="hidden" />
              </label>
            </div>
            <button
              type="button"
              onClick={() => openCreateUser('teacher')}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-medium min-h-[44px]"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Guru</span>
            </button>
          </div>

          {teachers.length === 0 ? (
            <EmptyState
              icon={<Users className="w-6 h-6" />}
              title="Belum ada guru"
              description="Tambahkan guru secara manual atau unggah CSV untuk mulai menyusun bank soal."
            />
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Nama Guru</th>
                    <th className="py-3 px-4">NIP</th>
                    <th className="py-3 px-4">Email</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {teachers.map((t) => (
                    <tr key={t.id}>
                      <td className="py-3 px-4 font-medium">{t.full_name}</td>
                      <td className="py-3 px-4 font-mono text-xs">{t.identifier || '-'}</td>
                      <td className="py-3 px-4 text-xs">{t.email}</td>
                      <td className="py-3 px-4">
                        <StatusLabel tone={t.is_active ? 'success' : 'neutral'} label={t.is_active ? 'Aktif' : 'Nonaktif'} />
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => openEditUser('teacher', t)}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(t);
                              setNewPass('');
                            }}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium inline-flex items-center gap-1"
                          >
                            <KeyRound className="w-3.5 h-3.5" /> Reset
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteConfirm({
                                open: true,
                                title: `${t.is_active ? 'Nonaktifkan' : 'Aktifkan'} Akun Guru`,
                                message: `Apakah Anda yakin ingin ${t.is_active ? 'menonaktifkan' : 'mengaktifkan kembali'} akun guru "${t.full_name}" (${t.email})?`,
                                onConfirm: async () => {
                                  await dataService.toggleUserActive(t.id, !t.is_active);
                                  showToast('Status guru diperbarui.', 'success');
                                  await loadData();
                                  setDeleteConfirm(null);
                                },
                              })
                            }
                            className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            {t.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : currentPath.startsWith('/admin/siswa') ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => exportToCsv('template-import-siswa', ['nis', 'nama', 'kelas', 'password'], [['2026009', 'Rani Oktavia', classes[0]?.name || 'XII IPA 1', 'SiswaPass123!']])}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Download className="w-4 h-4" />
                <span>Unduh Template CSV</span>
              </button>
              <label className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>Import Siswa (CSV)</span>
                <input type="file" accept=".csv,.txt" onChange={(e) => handleImportCsv(e, 'student')} className="hidden" />
              </label>
            </div>
            <button
              type="button"
              onClick={() => openCreateUser('student')}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-medium min-h-[44px]"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Siswa</span>
            </button>
          </div>

          {students.length === 0 ? (
            <EmptyState
              icon={<GraduationCap className="w-6 h-6" />}
              title="Belum ada siswa terdaftar"
              description="Tambahkan siswa baru atau unggah file CSV berisi NIS, nama, dan kelas."
            />
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">NIS</th>
                    <th className="py-3 px-4">Nama Siswa</th>
                    <th className="py-3 px-4">Kelas</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {students.map((st) => (
                    <tr key={st.id}>
                      <td className="py-3 px-4 font-mono text-xs font-semibold">{st.identifier}</td>
                      <td className="py-3 px-4 font-medium">{st.full_name}</td>
                      <td className="py-3 px-4 text-xs">{studentClassMap.get(st.id)?.name || 'Belum diatur'}</td>
                      <td className="py-3 px-4">
                        <StatusLabel tone={st.is_active ? 'success' : 'neutral'} label={st.is_active ? 'Aktif' : 'Nonaktif'} />
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => openEditUser('student', st)}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(st);
                              setNewPass('');
                            }}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium"
                          >
                            Reset Sandi
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteConfirm({
                                open: true,
                                title: `${st.is_active ? 'Nonaktifkan' : 'Aktifkan'} Akun Siswa`,
                                message: `Apakah Anda yakin ingin ${st.is_active ? 'menonaktifkan' : 'mengaktifkan kembali'} akses ujian untuk siswa "${st.full_name}" (NIS: ${st.identifier})?`,
                                onConfirm: async () => {
                                  await dataService.toggleUserActive(st.id, !st.is_active);
                                  showToast('Status siswa diperbarui.', 'success');
                                  await loadData();
                                  setDeleteConfirm(null);
                                },
                              })
                            }
                            className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            {st.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : currentPath.startsWith('/admin/kelas') || currentPath.startsWith('/admin/mapel') ? (
        <div className="space-y-6">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setAcademicTab('classes')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold ${
                academicTab === 'classes' ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Daftar Kelas ({classes.length})
            </button>
            <button
              type="button"
              onClick={() => setAcademicTab('subjects')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold ${
                academicTab === 'subjects' ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Mata Pelajaran ({subjects.length})
            </button>
            <button
              type="button"
              onClick={() => setAcademicTab('assignments')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold ${
                academicTab === 'assignments' ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Guru Pengampu ({assignments.length})
            </button>
          </div>

          {academicTab === 'classes' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setClassModalOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 text-white px-4 py-2.5 text-sm font-medium"
                >
                  <Plus className="w-4 h-4" /> Tambah Kelas
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {classes.map((c) => {
                  const totalStudents = classStudents.filter((cs) => cs.class_id === c.id).length;
                  return (
                    <div key={c.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex items-start justify-between">
                      <div>
                        <h3 className="font-semibold text-slate-900 dark:text-slate-100">{c.name}</h3>
                        <p className="text-xs text-slate-500 mt-1">
                          Tingkat {c.grade_level} · {c.academic_year} · {totalStudents} siswa
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteConfirm({
                            open: true,
                            title: 'Hapus Kelas',
                            message: `Apakah Anda yakin ingin menghapus kelas "${c.name}"? Siswa di kelas ini akan dilepas dari penugasan kelas.`,
                            onConfirm: async () => {
                              await dataService.deleteClass(c.id);
                              showToast('Kelas berhasil dihapus.', 'info');
                              await loadData();
                              setDeleteConfirm(null);
                            },
                          })
                        }
                        className="p-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors"
                        title="Hapus Kelas"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {academicTab === 'subjects' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setSubjModalOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 text-white px-4 py-2.5 text-sm font-medium"
                >
                  <Plus className="w-4 h-4" /> Tambah Mata Pelajaran
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {subjects.map((s) => (
                  <div key={s.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex items-start justify-between">
                    <div>
                      <p className="text-xs font-mono text-blue-600 dark:text-blue-400">{s.code}</p>
                      <h3 className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">{s.name}</h3>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteConfirm({
                          open: true,
                          title: 'Hapus Mata Pelajaran',
                          message: `Apakah Anda yakin ingin menghapus mata pelajaran "${s.name}" (${s.code})?`,
                          onConfirm: async () => {
                            await dataService.deleteSubject(s.id);
                            showToast('Mata pelajaran berhasil dihapus.', 'info');
                            await loadData();
                            setDeleteConfirm(null);
                          },
                        })
                      }
                      className="p-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors"
                      title="Hapus Mata Pelajaran"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {academicTab === 'assignments' && (
            <div className="space-y-6">
              <form
                onSubmit={handleAddAssignment}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
              >
                <div>
                  <label className="block text-xs font-medium mb-1">Guru</label>
                  <select
                    required
                    value={assignForm.teacher_id}
                    onChange={(e) => setAssignForm((f) => ({ ...f, teacher_id: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    <option value="">Pilih Guru</option>
                    {teachers.map((t) => (
                      <option key={t.id} value={t.id}>{t.full_name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Kelas</label>
                  <select
                    required
                    value={assignForm.class_id}
                    onChange={(e) => setAssignForm((f) => ({ ...f, class_id: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    <option value="">Pilih Kelas</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Mata Pelajaran</label>
                  <select
                    required
                    value={assignForm.subject_id}
                    onChange={(e) => setAssignForm((f) => ({ ...f, subject_id: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    <option value="">Pilih Mapel</option>
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <button type="submit" className="rounded-xl bg-blue-600 text-white py-2.5 px-4 text-sm font-medium">
                  Tetapkan Pengampu
                </button>
              </form>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500">
                      <th className="py-3 px-4">Guru</th>
                      <th className="py-3 px-4">Kelas</th>
                      <th className="py-3 px-4">Mata Pelajaran</th>
                      <th className="py-3 px-4 text-right">Hapus</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                    {assignments.map((a) => (
                      <tr key={a.id}>
                        <td className="py-3 px-4 font-medium">{teachers.find((t) => t.id === a.teacher_id)?.full_name || '-'}</td>
                        <td className="py-3 px-4">{classes.find((c) => c.id === a.class_id)?.name || '-'}</td>
                        <td className="py-3 px-4">{subjects.find((s) => s.id === a.subject_id)?.name || '-'}</td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteConfirm({
                                open: true,
                                title: 'Hapus Penugasan Guru',
                                message: 'Apakah Anda yakin ingin menghapus penugasan mengajar untuk kelas dan mata pelajaran ini?',
                                onConfirm: async () => {
                                  await dataService.deleteTeacherAssignment(a.id);
                                  showToast('Penugasan berhasil dihapus.', 'info');
                                  await loadData();
                                  setDeleteConfirm(null);
                                },
                              })
                            }
                            className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors"
                            title="Hapus Penugasan"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : currentPath.startsWith('/admin/laporan') || currentPath.startsWith('/admin/ujian') ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 no-print">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Rekap seluruh ujian sekolah, nilai peserta, dan catatan pelanggaran anti-nyontek.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportSchoolReport}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <FileSpreadsheet className="w-4 h-4" /> Ekspor Excel
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 text-white px-3.5 py-2 text-xs font-medium"
              >
                <Printer className="w-4 h-4" /> Cetak PDF
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Judul Ujian</th>
                  <th className="py-3 px-4">Mapel</th>
                  <th className="py-3 px-4">Token</th>
                  <th className="py-3 px-4 text-right">Peserta Selesai</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {exams.map((ex) => {
                  const exSessions = sessions.filter((s) => s.exam_id === ex.id);
                  const subj = subjects.find((s) => s.id === ex.subject_id);
                  return (
                    <tr key={ex.id}>
                      <td className="py-3 px-4 font-medium">{ex.title}</td>
                      <td className="py-3 px-4 text-xs">{subj?.name || '-'}</td>
                      <td className="py-3 px-4 font-mono text-xs">{ex.token}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {exSessions.filter((s) => s.status === 'completed').length} / {exSessions.length}
                      </td>
                      <td className="py-3 px-4">
                        <StatusLabel
                          tone={ex.status === 'published' ? 'success' : 'neutral'}
                          label={ex.status === 'published' ? 'Terpublikasi' : 'Draf'}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold">Log Pelanggaran Siswa</h3>
            </div>
            {violations.length === 0 ? (
              <p className="p-5 text-sm text-slate-500">Belum ada pelanggaran tercatat di sekolah ini.</p>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Waktu</th>
                    <th className="py-3 px-4">Siswa</th>
                    <th className="py-3 px-4">Jenis</th>
                    <th className="py-3 px-4">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {violations.slice(0, 30).map((v) => {
                    const st = students.find((s) => s.id === v.student_id);
                    return (
                      <tr key={v.id}>
                        <td className="py-3 px-4 font-mono text-xs whitespace-nowrap">
                          {new Date(v.occurred_at).toLocaleString('id-ID')}
                        </td>
                        <td className="py-3 px-4 font-medium">{st?.full_name || '-'}</td>
                        <td className="py-3 px-4 font-mono text-xs text-rose-600 dark:text-rose-400">{v.type}</td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">{v.detail}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : currentPath.startsWith('/admin/pengaturan') ? (
        <div className="max-w-xl">
          <form
            onSubmit={handleSavePolicy}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
          >
            <div>
              <h2 className="text-base font-semibold">Kebijakan Anti-Nyontek Tingkat Sekolah</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Pengaturan default ini diterapkan untuk ujian di {school?.name}.
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5">Batas Pelanggaran Default (Sebelum Terkunci)</label>
              <input
                type="number"
                min={1}
                max={20}
                value={school?.default_violation_limit || 3}
                onChange={(e) =>
                  setSchool((s) => (s ? { ...s, default_violation_limit: Number(e.target.value) } : s))
                }
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm font-mono"
              />
            </div>
            <label className="flex items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div>
                <p className="text-sm font-medium">Wajibkan Mode Layar Penuh (Fullscreen)</p>
                <p className="text-xs text-slate-500">Keluar dari layar penuh otomatis menjeda ujian.</p>
              </div>
              <input
                type="checkbox"
                checked={Boolean(school?.require_fullscreen)}
                onChange={(e) => setSchool((s) => (s ? { ...s, require_fullscreen: e.target.checked } : s))}
                className="w-5 h-5"
              />
            </label>
            <label className="flex items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div>
                <p className="text-sm font-medium">Aktifkan Watermark Nama &amp; NIS Siswa</p>
                <p className="text-xs text-slate-500">Menampilkan watermark samar di latar halaman soal.</p>
              </div>
              <input
                type="checkbox"
                checked={Boolean(school?.enable_watermark)}
                onChange={(e) => setSchool((s) => (s ? { ...s, enable_watermark: e.target.checked } : s))}
                className="w-5 h-5"
              />
            </label>
            <button type="submit" className="rounded-xl bg-blue-600 text-white px-5 py-2.5 text-sm font-medium">
              Simpan Kebijakan Sekolah
            </button>
          </form>
        </div>
      ) : (
        /* DASHBOARD ADMIN SEKOLAH */
        <div className="space-y-8">
          <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/20 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-200">URL Login Khusus Sekolah ({school?.code || 'KODE'})</h3>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 font-mono break-all">
                {window.location.origin}/login?sekolah={school?.code || ''}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => copySchoolLoginLink(school?.code)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium hover:bg-blue-50 dark:hover:bg-slate-800"
              >
                <Copy className="w-3.5 h-3.5 text-blue-600" />
                <span>Salin Tautan</span>
              </button>
              <a
                href={`/login?sekolah=${encodeURIComponent(school?.code || '')}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-2 text-xs font-medium"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Buka Halaman Login</span>
              </a>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="Guru Terdaftar"
              value={teachers.length}
              hint={`${teachers.filter((t) => t.is_active).length} aktif`}
              icon={<Users className="w-4 h-4" />}
            />
            <StatCard
              label="Siswa Terdaftar"
              value={students.length}
              hint={`Maks. ${school?.max_students || 0} siswa`}
              icon={<GraduationCap className="w-4 h-4" />}
            />
            <StatCard
              label="Kelas & Mapel"
              value={`${classes.length} / ${subjects.length}`}
              hint="Kelas / Mata Pelajaran"
              icon={<Layers className="w-4 h-4" />}
            />
            <StatCard
              label="Ujian Sekolah"
              value={exams.length}
              hint={`${violations.length} catatan pelanggaran`}
              icon={<ClipboardList className="w-4 h-4" />}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold">Ujian Terbaru</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('/admin/laporan')}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Lihat Rekap
                </button>
              </div>
              {exams.length === 0 ? (
                <p className="text-sm text-slate-500">Belum ada ujian dibuat guru.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {exams.slice(0, 5).map((ex) => (
                    <div key={ex.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{ex.title}</p>
                        <p className="text-xs text-slate-500 font-mono">Token: {ex.token} · {ex.duration_minutes} menit</p>
                      </div>
                      <StatusLabel tone={ex.status === 'published' ? 'success' : 'neutral'} label={ex.status === 'published' ? 'Aktif' : 'Draf'} />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold">Pintasan Pengelolaan</h2>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('/admin/guru')}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 text-left hover:border-blue-500 transition-colors"
                >
                  <Users className="w-5 h-5 text-blue-600 mb-2" />
                  <p className="text-sm font-semibold">Kelola Guru</p>
                  <p className="text-xs text-slate-500 mt-0.5">Tambah &amp; import CSV</p>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/admin/siswa')}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 text-left hover:border-blue-500 transition-colors"
                >
                  <GraduationCap className="w-5 h-5 text-blue-600 mb-2" />
                  <p className="text-sm font-semibold">Kelola Siswa</p>
                  <p className="text-xs text-slate-500 mt-0.5">NIS, kelas &amp; sandi</p>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/admin/kelas')}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 text-left hover:border-blue-500 transition-colors"
                >
                  <BookOpen className="w-5 h-5 text-blue-600 mb-2" />
                  <p className="text-sm font-semibold">Kelas &amp; Mapel</p>
                  <p className="text-xs text-slate-500 mt-0.5">Atur guru pengampu</p>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/admin/pengaturan')}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 text-left hover:border-blue-500 transition-colors"
                >
                  <Settings className="w-5 h-5 text-blue-600 mb-2" />
                  <p className="text-sm font-semibold">Kebijakan Ujian</p>
                  <p className="text-xs text-slate-500 mt-0.5">Batas pelanggaran</p>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tambah / Edit Guru atau Siswa */}
      <Modal
        open={userModal.open}
        onClose={() => setUserModal((m) => ({ ...m, open: false }))}
        title={
          userModal.editing
            ? `Edit ${userModal.role === 'teacher' ? 'Guru' : 'Siswa'}`
            : `Tambah ${userModal.role === 'teacher' ? 'Guru' : 'Siswa'}`
        }
      >
        <form onSubmit={handleSaveUser} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Nama Lengkap</label>
            <input
              type="text"
              required
              value={userForm.full_name}
              onChange={(e) => setUserForm((f) => ({ ...f, full_name: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">
              {userModal.role === 'student' ? 'NIS (Nomor Induk Siswa)' : 'NIP'}
            </label>
            <input
              type="text"
              required={userModal.role === 'student'}
              value={userForm.identifier}
              onChange={(e) => setUserForm((f) => ({ ...f, identifier: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm font-mono"
            />
          </div>
          {userModal.role === 'teacher' && (
            <div>
              <label className="block text-xs font-medium mb-1">Email</label>
              <input
                type="email"
                required
                value={userForm.email}
                onChange={(e) => setUserForm((f) => ({ ...f, email: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
              />
            </div>
          )}
          {userModal.role === 'student' && (
            <div>
              <label className="block text-xs font-medium mb-1">Kelas</label>
              <select
                value={userForm.class_id}
                onChange={(e) => setUserForm((f) => ({ ...f, class_id: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
              >
                <option value="">-- Pilih Kelas --</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          )}
          {!userModal.editing && (
            <div>
              <label className="block text-xs font-medium mb-1">Kata Sandi Awal</label>
              <input
                type="password"
                required
                minLength={6}
                value={userForm.password}
                onChange={(e) => setUserForm((f) => ({ ...f, password: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
              />
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setUserModal((m) => ({ ...m, open: false }))}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium"
            >
              Batal
            </button>
            <button type="submit" className="rounded-xl bg-blue-600 text-white px-4 py-2 text-sm font-medium">
              Simpan
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Tambah Kelas */}
      <Modal open={classModalOpen} onClose={() => setClassModalOpen(false)} title="Tambah Kelas Baru">
        <form onSubmit={handleSaveClass} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Nama Kelas</label>
            <input
              type="text"
              required
              placeholder="Contoh: XII IPA 3"
              value={classForm.name}
              onChange={(e) => setClassForm((f) => ({ ...f, name: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Tingkat</label>
              <input
                type="text"
                value={classForm.grade_level}
                onChange={(e) => setClassForm((f) => ({ ...f, grade_level: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Tahun Ajaran</label>
              <input
                type="text"
                value={classForm.academic_year}
                onChange={(e) => setClassForm((f) => ({ ...f, academic_year: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setClassModalOpen(false)} className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">
              Batal
            </button>
            <button type="submit" className="rounded-xl bg-blue-600 text-white px-4 py-2 text-sm font-medium">
              Simpan
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Tambah Mapel */}
      <Modal open={subjModalOpen} onClose={() => setSubjModalOpen(false)} title="Tambah Mata Pelajaran">
        <form onSubmit={handleSaveSubject} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Kode Mapel</label>
            <input
              type="text"
              required
              placeholder="Contoh: BIO-W"
              value={subjForm.code}
              onChange={(e) => setSubjForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm font-mono uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Nama Mata Pelajaran</label>
            <input
              type="text"
              required
              placeholder="Contoh: Biologi"
              value={subjForm.name}
              onChange={(e) => setSubjForm((f) => ({ ...f, name: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSubjModalOpen(false)} className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">
              Batal
            </button>
            <button type="submit" className="rounded-xl bg-blue-600 text-white px-4 py-2 text-sm font-medium">
              Simpan
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Reset Sandi */}
      <Modal open={Boolean(resetTarget)} onClose={() => setResetTarget(null)} title="Reset Kata Sandi" subtitle={resetTarget?.full_name}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!profile || !resetTarget) return;
            try {
              await dataService.resetUserPassword(resetTarget.id, newPass, profile);
              showToast('Kata sandi berhasil direset.', 'success');
              setResetTarget(null);
              setNewPass('');
            } catch (err) {
              showToast((err as Error).message, 'error');
            }
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-medium mb-1">Kata Sandi Baru</label>
            <input
              type="password"
              required
              minLength={6}
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setResetTarget(null)} className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">
              Batal
            </button>
            <button type="submit" className="rounded-xl bg-blue-600 text-white px-4 py-2 text-sm font-medium">
              Simpan Sandi
            </button>
          </div>
        </form>
      </Modal>

      {/* Dialog Konfirmasi Hapus Destruktif */}
      {deleteConfirm && (
        <ConfirmModal
          open={deleteConfirm.open}
          onClose={() => setDeleteConfirm(null)}
          onConfirm={deleteConfirm.onConfirm}
          title={deleteConfirm.title}
          message={deleteConfirm.message}
          confirmLabel="Ya, Lanjutkan"
          tone="danger"
        />
      )}
    </AppShell>
  );
};

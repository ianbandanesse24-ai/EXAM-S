// Supabase Edge Function: grade-exam
// Menghitung nilai soal objektif secara aman di server (kunci jawaban tidak pernah dikirim ke siswa)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Otorisasi diperlukan.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user: caller }, error: authErr } = await userClient.auth.getUser();
    if (authErr || !caller) {
      return new Response(JSON.stringify({ error: 'Sesi pengguna tidak valid.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { session_id, force_submit = false } = await req.json();

    const { data: session, error: sessErr } = await adminClient
      .from('exam_sessions')
      .select('*, exams(*)')
      .eq('id', session_id)
      .single();

    if (sessErr || !session) {
      return new Response(JSON.stringify({ error: 'Sesi ujian tidak ditemukan.' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: callerProfile } = await adminClient
      .from('profiles')
      .select('id, role, school_id')
      .eq('id', caller.id)
      .single();

    const isOwnerStudent = session.student_id === caller.id;
    const isExamTeacher = callerProfile?.role === 'teacher' && session.exams?.teacher_id === caller.id;
    const isAdminOrDev =
      callerProfile?.role === 'developer' ||
      (callerProfile?.role === 'school_admin' && callerProfile.school_id === session.school_id);

    if (!isOwnerStudent && !isExamTeacher && !isAdminOrDev) {
      return new Response(JSON.stringify({ error: 'Anda tidak berhak menilai sesi ini.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (session.is_locked && isOwnerStudent && !force_submit) {
      return new Response(JSON.stringify({ error: 'Ujian sedang terkunci karena pelanggaran. Hubungi guru pengawas.' }), {
        status: 423,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Ambil semua soal pada ujian beserta kunci jawaban (hanya di server)
    const { data: examQuestions } = await adminClient
      .from('exam_questions')
      .select('question_id, weight_override, questions(*)')
      .eq('exam_id', session.exam_id);

    const { data: studentAnswers } = await adminClient
      .from('answers')
      .select('*')
      .eq('session_id', session_id);

    const answerMap = new Map((studentAnswers || []).map((a) => [a.question_id, a]));

    let totalWeight = 0;
    let earnedObjective = 0;
    let currentEssayScore = 0;

    for (const eq of examQuestions || []) {
      const q = eq.questions;
      if (!q) continue;
      const weight = Number(eq.weight_override ?? q.weight ?? 0);
      totalWeight += weight;

      const ans = answerMap.get(q.id);
      if (!ans) continue;

      if (q.type === 'essay') {
        currentEssayScore += Number(ans.earned_score || 0);
        continue;
      }

      let isCorrect = false;
      let earned = 0;
      const submitted = ans.answer_payload;
      const key = q.correct_answer;

      if (q.type === 'multiple_choice' || q.type === 'true_false') {
        isCorrect = String(submitted ?? '') === String(key ?? '');
        earned = isCorrect ? weight : 0;
      } else if (q.type === 'short_answer') {
        const normSub = String(submitted ?? '').trim().toLowerCase();
        const normKey = String(key ?? '').trim().toLowerCase();
        isCorrect = normSub.length > 0 && normSub === normKey;
        earned = isCorrect ? weight : 0;
      } else if (q.type === 'complex_multiple_choice') {
        const subArr = Array.isArray(submitted) ? submitted.map(String) : [];
        const keyArr = Array.isArray(key) ? key.map(String) : [];
        const matches = subArr.filter((x) => keyArr.includes(x)).length;
        const wrong = subArr.filter((x) => !keyArr.includes(x)).length;
        if (keyArr.length > 0 && wrong === 0 && matches === keyArr.length) {
          isCorrect = true;
          earned = weight;
        } else if (keyArr.length > 0 && matches > wrong) {
          isCorrect = false;
          earned = Number((((matches - wrong) / keyArr.length) * weight).toFixed(2));
        }
      }

      earnedObjective += earned;

      await adminClient
        .from('answers')
        .update({ is_correct: isCorrect, earned_score: earned })
        .eq('id', ans.id);
    }

    const rawScore = earnedObjective + currentEssayScore;
    const normalizedTotal = totalWeight > 0 ? Number(((rawScore / totalWeight) * 100).toFixed(2)) : 0;

    const { data: updatedSession } = await adminClient
      .from('exam_sessions')
      .update({
        status: 'completed',
        finished_at: new Date().toISOString(),
        objective_score: Number(earnedObjective.toFixed(2)),
        essay_score: Number(currentEssayScore.toFixed(2)),
        total_score: normalizedTotal,
      })
      .eq('id', session_id)
      .select()
      .single();

    const showScore = Boolean(session.exams?.show_score_to_student);

    return new Response(
      JSON.stringify({
        ok: true,
        show_score: showScore,
        total_score: showScore || !isOwnerStudent ? normalizedTotal : null,
        session: isOwnerStudent && !showScore
          ? { ...updatedSession, objective_score: null, essay_score: null, total_score: null }
          : updatedSession,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});

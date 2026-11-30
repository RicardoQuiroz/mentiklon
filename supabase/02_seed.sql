-- ════════════════════════════════════════════════════════════════
-- MENTIKLON · Datos de prueba
-- Ejecutar DESPUÉS de 01_schema.sql
-- Crea: 1 presentación demo con 8 slides + 1 sesión finalizada con
-- 3 participantes y respuestas, para que el historial muestre datos.
-- ════════════════════════════════════════════════════════════════

SET search_path TO mentiklon;

DO $$
DECLARE
  v_pres    BIGINT;
  v_choice  BIGINT; v_cloud BIGINT; v_open BIGINT; v_scales BIGINT;
  v_rank    BIGINT; v_qa    BIGINT; v_quiz BIGINT; v_board  BIGINT;
  v_ses     BIGINT;
  v_ana     BIGINT; v_luis  BIGINT; v_marta BIGINT;
  v_q1      BIGINT;
BEGIN
  -- Presentación demo
  INSERT INTO presentations (name) VALUES ('Demo Mentiklon') RETURNING id INTO v_pres;

  -- Slides (uno de cada tipo principal)
  INSERT INTO slides (presentation_id, position, type, config) VALUES
    (v_pres, 0, 'choice',
     '{"question":"¿Cuál es tu color favorito?","options":["Rojo","Azul","Verde","Amarillo"],"chart":"bars","multiple":false}')
    RETURNING id INTO v_choice;
  INSERT INTO slides (presentation_id, position, type, config) VALUES
    (v_pres, 1, 'wordcloud',
     '{"question":"Describe este taller en una palabra","entries":2}')
    RETURNING id INTO v_cloud;
  INSERT INTO slides (presentation_id, position, type, config) VALUES
    (v_pres, 2, 'open',
     '{"question":"¿Qué mejorarías del curso?","layout":"bubbles"}')
    RETURNING id INTO v_open;
  INSERT INTO slides (presentation_id, position, type, config) VALUES
    (v_pres, 3, 'scales',
     '{"question":"Valora estas afirmaciones","statements":["El contenido fue claro","El ritmo fue adecuado","Lo recomendaría"],"min":1,"max":5,"display":"sliders"}')
    RETURNING id INTO v_scales;
  INSERT INTO slides (presentation_id, position, type, config) VALUES
    (v_pres, 4, 'ranking',
     '{"question":"Ordena por prioridad","items":["Precio","Calidad","Rapidez"]}')
    RETURNING id INTO v_rank;
  INSERT INTO slides (presentation_id, position, type, config) VALUES
    (v_pres, 5, 'qa',
     '{"question":"Envía tus preguntas"}')
    RETURNING id INTO v_qa;
  INSERT INTO slides (presentation_id, position, type, config) VALUES
    (v_pres, 6, 'quiz_select',
     '{"question":"¿En qué año llegó el ser humano a la Luna?","options":["1965","1969","1972"],"correct":1,"timeLimit":30}')
    RETURNING id INTO v_quiz;
  INSERT INTO slides (presentation_id, position, type, config) VALUES
    (v_pres, 7, 'leaderboard',
     '{"question":"🏆 Clasificación final","top":10}')
    RETURNING id INTO v_board;

  -- Sesión finalizada (para probar el historial de inmediato)
  INSERT INTO sessions (presentation_id, code, status, current_slide, started_at, ended_at)
  VALUES (v_pres, '111111', 'ended', 7, now() - interval '1 day', now() - interval '1 day' + interval '40 minutes')
  RETURNING id INTO v_ses;

  INSERT INTO participants (session_id, token, name, score) VALUES
    (v_ses, 'demo-ana-'   || gen_random_uuid(), 'Ana',   950) RETURNING id INTO v_ana;
  INSERT INTO participants (session_id, token, name, score) VALUES
    (v_ses, 'demo-luis-'  || gen_random_uuid(), 'Luis',  780) RETURNING id INTO v_luis;
  INSERT INTO participants (session_id, token, name, score) VALUES
    (v_ses, 'demo-marta-' || gen_random_uuid(), 'Marta',   0) RETURNING id INTO v_marta;

  -- Respuestas: opción múltiple (Azul gana 2-1)
  INSERT INTO responses (session_id, slide_id, participant_id, payload) VALUES
    (v_ses, v_choice, v_ana,   '{"selected":1}'),
    (v_ses, v_choice, v_luis,  '{"selected":1}'),
    (v_ses, v_choice, v_marta, '{"selected":0}');

  -- Nube de palabras
  INSERT INTO responses (session_id, slide_id, participant_id, payload) VALUES
    (v_ses, v_cloud, v_ana,   '{"words":["útil","dinámico"]}'),
    (v_ses, v_cloud, v_luis,  '{"words":["útil","práctico"]}'),
    (v_ses, v_cloud, v_marta, '{"words":["interesante"]}');

  -- Respuesta abierta
  INSERT INTO responses (session_id, slide_id, participant_id, payload) VALUES
    (v_ses, v_open, v_ana,  '{"text":"Más ejemplos prácticos"}'),
    (v_ses, v_open, v_luis, '{"text":"Sesiones más cortas"}');

  -- Escalas
  INSERT INTO responses (session_id, slide_id, participant_id, payload) VALUES
    (v_ses, v_scales, v_ana,   '{"values":[5,4,5]}'),
    (v_ses, v_scales, v_luis,  '{"values":[4,3,4]}'),
    (v_ses, v_scales, v_marta, '{"values":[3,4,4]}');

  -- Ranking
  INSERT INTO responses (session_id, slide_id, participant_id, payload) VALUES
    (v_ses, v_rank, v_ana,  '{"order":[1,0,2]}'),
    (v_ses, v_rank, v_luis, '{"order":[1,2,0]}');

  -- Q&A: una pregunta con un upvote
  INSERT INTO responses (session_id, slide_id, participant_id, payload) VALUES
    (v_ses, v_qa, v_marta, '{"kind":"question","text":"¿Habrá una segunda parte del curso?"}')
    RETURNING id INTO v_q1;
  INSERT INTO responses (session_id, slide_id, participant_id, payload) VALUES
    (v_ses, v_qa, v_ana, jsonb_build_object('kind', 'upvote', 'qid', v_q1));

  -- Quiz (Ana y Luis aciertan, Marta falla)
  INSERT INTO responses (session_id, slide_id, participant_id, payload) VALUES
    (v_ses, v_quiz, v_ana,   '{"selected":1}'),
    (v_ses, v_quiz, v_luis,  '{"selected":1}'),
    (v_ses, v_quiz, v_marta, '{"selected":2}');

  RAISE NOTICE 'Datos de prueba creados. Presentación id=%', v_pres;
END $$;

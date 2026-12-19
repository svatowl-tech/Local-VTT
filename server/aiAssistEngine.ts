import {
  buildAuthHeaders,
  isValidHttpUrl,
  readStoredAiConfig,
  resolveTextEndpoint,
} from './openAiEndpointConfig';

export type AiAssistTask =
  | 'scene_title'
  | 'scene_description'
  | 'map_metadata'
  | 'session_summary'
  | 'master_notes'
  | 'quest_hooks'
  | 'npc_dialogue'
  | 'combat_description'
  | 'atmosphere'
  | 'lore_translate'
  | 'lore_summarize'
  | 'art_prompt';

export interface AiAssistRequest {
  task: AiAssistTask;
  context?: Record<string, any>;
  targetLanguage?: string;
  override?: {
    baseUrl?: string;
    apiKey?: string;
    model?: string;
  };
}

export interface AiAssistResponse {
  success: boolean;
  task: AiAssistTask;
  text?: string;
  data?: any;
  error?: string;
}

const MAX_CONTEXT_CHARS = 12000;
const ASSIST_TIMEOUT_MS = 60000;

function sanitizeText(val: unknown, maxLen = 4000): string {
  if (typeof val === 'string') return val.trim().slice(0, maxLen);
  if (Array.isArray(val)) {
    return val
      .map((item) => sanitizeText(item, 400))
      .filter(Boolean)
      .join(', ')
      .slice(0, maxLen);
  }
  if (val && typeof val === 'object') {
    try {
      return JSON.stringify(val).slice(0, maxLen);
    } catch {
      return '';
    }
  }
  return val !== undefined && val !== null ? String(val).slice(0, maxLen) : '';
}

function buildTaskPrompt(
  task: AiAssistTask,
  ctx: Record<string, any>,
  targetLanguage: string
): { system: string; user: string; expectJson: boolean; temperature: number; maxTokens: number } {
  const safeName = sanitizeText(ctx.name || ctx.title || '', 200);
  const safeDesc = sanitizeText(ctx.description || ctx.text || ctx.content || '', 6000);
  const safeNotes = sanitizeText(ctx.notes || ctx.events || '', 3000);
  const safeTags = sanitizeText(ctx.tags || ctx.entities || ctx.combatants || '', 1200);
  const safeExtra = sanitizeText(ctx.extra || ctx.hint || ctx.scene || ctx.location || '', 1200);
  const safeFile = sanitizeText(ctx.fileName || ctx.category || '', 300);

  switch (task) {
    case 'scene_title':
      return {
        expectJson: true,
        temperature: 0.75,
        maxTokens: 320,
        system:
          'Ты помощник ведущего настольных ролевых игр (D&D, Pathfinder и др.). Отвечай строго валидным JSON без markdown-обрамления: {"recommended":"...", "titles":["...", "...", "..."]}. Все названия на русском языке, короткие и атмосферные (2–5 слов).',
        user: `Придумай 4 выразительных названия для сцены на виртуальном столе.\nТекущее название: ${safeName || 'Без названия'}\nКарта / файл: ${safeFile || 'не указана'}\nЗаметки / контекст: ${safeDesc || safeNotes || safeExtra || 'нет'}`,
      };

    case 'scene_description':
      return {
        expectJson: false,
        temperature: 0.75,
        maxTokens: 450,
        system:
          'Ты опытный ведущий НРИ. Напиши краткое, живое вводное описание сцены для зачитывания игрокам (3–5 предложений, русский язык, без заголовков, списков и markdown).',
        user: `Название сцены: ${safeName || 'Неизвестная локация'}\nКарта: ${safeFile || 'не указана'}\nОбъекты / детали: ${safeTags || safeExtra || 'нет'}\nЗаметки: ${safeDesc || safeNotes || 'нет'}`,
      };

    case 'map_metadata':
      return {
        expectJson: true,
        temperature: 0.5,
        maxTokens: 450,
        system:
          'Ты каталогизатор карт для НРИ. Верни строго JSON без markdown: {"name":"...", "category":"...", "tags":["..."], "description":"..."}. Категория — одно короткое слово на русском (например: Подземелье, Город, Лес, Таверна, Замок, Море, Пещера, Поле боя). Тегов от 3 до 6 (короткие русские слова в нижнем регистре). Описание — 1–2 предложения.',
        user: `Подбери аккуратное название, категорию, теги и короткое описание для карты в библиотеке.\nИмя файла: ${safeFile || safeName || 'map'}\nТекущее название: ${safeName || 'нет'}\nДополнительно: ${safeDesc || safeExtra || 'нет'}`,
      };

    case 'session_summary':
      return {
        expectJson: false,
        temperature: 0.65,
        maxTokens: 700,
        system:
          'Ты летописец настольной ролевой кампании. Составь связный, лаконичный итог прошедшей игровой сессии на русском языке (1–2 абзаца + короткий список ключевых событий, простой текст без HTML).',
        user: `Сессия: ${safeName || 'Без названия'}\nСобытия / заметки: ${safeNotes || safeDesc || 'нет'}\nЛокация / квесты: ${safeExtra || safeTags || 'нет'}`,
      };

    case 'master_notes':
      return {
        expectJson: false,
        temperature: 0.7,
        maxTokens: 650,
        system:
          'Ты ассистент ведущего НРИ. Подготовь практичные, компактные заметки мастера для подготовки к сессии: 2–3 ключевых поворота, 1–2 детали атмосферы и 1 совет по темпу сцены. Пиши простым текстом на русском без лишней воды.',
        user: `Сессия / сцена: ${safeName || 'Текущая сессия'}\nТекущие заметки: ${safeNotes || safeDesc || 'нет'}\nКонтекст кампании: ${safeExtra || safeTags || 'нет'}`,
      };

    case 'quest_hooks':
      return {
        expectJson: false,
        temperature: 0.85,
        maxTokens: 600,
        system:
          'Ты сценарист настольных ролевых игр. Предложи 3–4 свежих, конкретных хука квестов на русском языке. Каждый пункт: короткое название, зацепка и потенциальное осложнение. Без HTML.',
        user: `Текущий квест / тема: ${safeName || 'Свободное приключение'}\nОписание: ${safeDesc || safeNotes || 'нет'}\nКонтекст мира / локации: ${safeExtra || safeTags || 'нет'}`,
      };

    case 'npc_dialogue':
      return {
        expectJson: false,
        temperature: 0.85,
        maxTokens: 500,
        system:
          'Ты автор диалогов для НРИ. Напиши 4 характерные реплики от лица персонажа (приветствие, намёк/информация, раздражение или угроза, прощание) на русском языке. Передай характер и манеру речи. Без лишних предисловий.',
        user: `Персонаж (NPC): ${safeName || 'Безымянный персонаж'}\nРоль / описание: ${safeDesc || safeNotes || 'нет'}\nОтношение / контекст: ${safeExtra || safeTags || 'нейтральное'}`,
      };

    case 'combat_description':
      return {
        expectJson: false,
        temperature: 0.8,
        maxTokens: 450,
        system:
          'Ты ведущий НРИ, мастер динамичных боевых сцен. Опиши начало или текущий напряжённый момент боя в 3–5 ярких предложениях на русском языке для зачитывания игрокам. Без чисел, статблоков и HTML.',
        user: `Сцена / локация: ${safeName || safeExtra || 'Поле боя'}\nУчастники боя: ${safeTags || 'неизвестные противники'}\nДополнительно: ${safeDesc || safeNotes || 'раунд начинается'}`,
      };

    case 'atmosphere':
      return {
        expectJson: false,
        temperature: 0.8,
        maxTokens: 400,
        system:
          'Ты ведущий НРИ. Опиши атмосферу локации через зрение, звуки, запахи и ощущения в 3–4 образных предложениях на русском языке, чтобы погрузить игроков. Без HTML и списков.',
        user: `Локация / сцена: ${safeName || safeExtra || 'Неизвестное место'}\nДетали: ${safeDesc || safeNotes || safeTags || 'нет'}`,
      };

    case 'lore_translate':
      return {
        expectJson: false,
        temperature: 0.3,
        maxTokens: 1600,
        system: `Ты точный переводчик текстов по настольным ролевым играм. Переведи текст на ${targetLanguage}, сохраняя термины, смысл и структуру абзацев. Выведи только перевод без комментариев.`,
        user: safeDesc || safeNotes || safeName,
      };

    case 'lore_summarize':
      return {
        expectJson: false,
        temperature: 0.4,
        maxTokens: 500,
        system:
          'Ты редактор энциклопедии мира НРИ. Сделай краткий, ёмкий пересказ текста на русском языке (3–5 предложений + при необходимости 2–3 ключевых факта). Без HTML.',
        user: `Заголовок: ${safeName || 'Статья'}\nТекст:\n${safeDesc || safeNotes}`,
      };

    case 'art_prompt':
      return {
        expectJson: false,
        temperature: 0.7,
        maxTokens: 350,
        system:
          'You are an expert prompt engineer for fantasy TTRPG illustration generation. Given a scene, character, or location context (possibly in Russian), output ONE concise, vivid English image generation prompt (50–80 words). Include subject, setting, lighting, composition, and mood. Output ONLY the prompt text, no quotes or commentary.',
        user: `Entity / Scene: ${safeName || 'fantasy scene'}\nCategory: ${safeFile || 'illustration'}\nDescription / Notes: ${safeDesc || safeNotes || 'none'}\nExtra context / Entities on scene: ${safeTags || safeExtra || 'none'}`,
      };
  }
}

function stripThinkBlocks(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

function parseJsonLoose(raw: string): any | null {
  const cleaned = stripThinkBlocks(raw);
  try {
    return JSON.parse(cleaned);
  } catch {
    // Try code fence
  }
  const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fence) {
    try {
      return JSON.parse(fence[1].trim());
    } catch {
      // continue
    }
  }
  const first = cleaned.indexOf('{');
  const last = cleaned.lastIndexOf('}');
  if (first !== -1 && last > first) {
    const candidate = cleaned.slice(first, last + 1).replace(/,\s*([}\]])/g, '$1');
    try {
      return JSON.parse(candidate);
    } catch {
      return null;
    }
  }
  return null;
}

export async function runAiAssist(req: AiAssistRequest): Promise<AiAssistResponse> {
  const stored = readStoredAiConfig();
  if (!stored.enabled && !req.override?.baseUrl) {
    return {
      success: false,
      task: req.task,
      error: 'ИИ-функции выключены. Включите их в настройках «ИИ-провайдер (Custom API)».',
    };
  }

  const endpoint = resolveTextEndpoint(req.override);
  if (!isValidHttpUrl(endpoint.baseUrl)) {
    return {
      success: false,
      task: req.task,
      error: 'Укажите корректный HTTP/HTTPS адрес API в настройках ИИ.',
    };
  }

  if (!endpoint.apiKey && !endpoint.isLocal && endpoint.baseUrl.includes('api.openai.com')) {
    return {
      success: false,
      task: req.task,
      error: 'Для облачного OpenAI API требуется указать API-ключ.',
    };
  }

  const ctx = req.context && typeof req.context === 'object' ? req.context : {};
  const ctxSize = JSON.stringify(ctx).length;
  if (ctxSize > MAX_CONTEXT_CHARS * 4) {
    return {
      success: false,
      task: req.task,
      error: 'Слишком большой объем входного текста для одного запроса.',
    };
  }

  const targetLanguage = sanitizeText(req.targetLanguage || 'русский', 40) || 'русский';
  const promptSpec = buildTaskPrompt(req.task, ctx, targetLanguage);

  const buildBody = (includeJsonFormat: boolean): Record<string, any> => {
    const body: Record<string, any> = {
      model: endpoint.model,
      messages: [
        { role: 'system', content: promptSpec.system },
        { role: 'user', content: promptSpec.user.slice(0, MAX_CONTEXT_CHARS) },
      ],
      temperature: promptSpec.temperature,
      max_tokens: promptSpec.maxTokens,
    };
    if (includeJsonFormat) {
      body.response_format = { type: 'json_object' };
    }
    return body;
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ASSIST_TIMEOUT_MS);

  try {
    const url = `${endpoint.baseUrl}/chat/completions`;
    const headers = buildAuthHeaders(endpoint.apiKey);

    let res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(buildBody(promptSpec.expectJson)),
      signal: controller.signal,
    });
    let rawText = await res.text();

    // Retry without response_format if the custom server does not support it
    if (promptSpec.expectJson && !res.ok && (res.status === 400 || res.status === 422)) {
      const lower = rawText.toLowerCase();
      if (
        lower.includes('response_format') ||
        lower.includes('json_object') ||
        lower.includes('unsupported')
      ) {
        res = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(buildBody(false)),
          signal: controller.signal,
        });
        rawText = await res.text();
      }
    }

    clearTimeout(timer);

    let parsed: any;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return {
        success: false,
        task: req.task,
        error: `Некорректный ответ от сервера ИИ (HTTP ${res.status}).`,
      };
    }

    if (!res.ok) {
      const msg =
        parsed?.error?.message ||
        (typeof parsed?.error === 'string' ? parsed.error : '') ||
        parsed?.message ||
        parsed?.detail ||
        `HTTP ${res.status}`;
      return {
        success: false,
        task: req.task,
        error: `Ошибка ИИ-сервера (${res.status}): ${String(msg).slice(0, 220)}`,
      };
    }

    const contentRaw = parsed?.choices?.[0]?.message?.content ?? parsed?.choices?.[0]?.text ?? '';
    const cleaned = stripThinkBlocks(String(contentRaw));

    if (!cleaned) {
      return {
        success: false,
        task: req.task,
        error: 'Модель вернула пустой ответ. Попробуйте повторить или выбрать другую модель.',
      };
    }

    if (promptSpec.expectJson) {
      const json = parseJsonLoose(cleaned);
      if (json && typeof json === 'object') {
        return {
          success: true,
          task: req.task,
          data: json,
          text: cleaned,
        };
      }
      return {
        success: true,
        task: req.task,
        data: null,
        text: cleaned,
      };
    }

    return {
      success: true,
      task: req.task,
      text: cleaned,
    };
  } catch (err: any) {
    clearTimeout(timer);
    if (err?.name === 'AbortError') {
      return {
        success: false,
        task: req.task,
        error: 'Превышено время ожидания ответа от ИИ-сервера (60 сек).',
      };
    }
    return {
      success: false,
      task: req.task,
      error: `Ошибка связи с ${endpoint.baseUrl}: ${err?.message || 'сервер недоступен'}`,
    };
  }
}

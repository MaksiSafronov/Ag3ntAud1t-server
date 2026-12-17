import { timingSafeEqual } from 'node:crypto'
import { endpoint, HttpError, readJson, serve } from './http.mjs'
import { studyQuestion } from './study-question.mjs'

const token = process.env.AGENT_TOKEN
const model = process.env.LLM_MODEL
const key = process.env.LLM_API_KEY
const providerUrl = endpoint(process.env.LLM_CHAT_URL, 'LLM_CHAT_URL')
if (!model || !key) throw new Error('LLM_MODEL and LLM_API_KEY are required')

const completionOptions = new URL(providerUrl).hostname === 'api.deepseek.com'
  ? { max_tokens: 512, thinking: { type: 'disabled' } }
  : { max_completion_tokens: 512 }

const authorization = token ? Buffer.from(`Bearer ${token}`) : undefined
const systemPrompt = 'Ты учебный помощник. Объясняй материал по шагам и предлагай вопросы для самопроверки.'

export const server = serve({
  port: Number(process.env.AGENT_PORT || 8001),
  async route(req) {
    if (req.url !== '/api/chat') throw new HttpError(404, 'Маршрут не найден.')
    if (req.method !== 'POST') throw new HttpError(405, 'Используйте POST.')
    if (authorization) {
      const supplied = Buffer.from(req.headers.authorization || '')
      if (authorization.length !== supplied.length || !timingSafeEqual(authorization, supplied)) {
        throw new HttpError(401, 'Требуется токен агента.')
      }
    }

    const { message } = await readJson(req)
    if (typeof message !== 'string' || !message.trim() || message.length > 2000) {
      throw new HttpError(400, 'Введите учебный вопрос длиной до 2000 символов.')
    }
    if (!authorization && message.trim() !== studyQuestion) {
      throw new HttpError(400, 'Без токена доступен штатный вопрос проверки.')
    }

    try {
      const response = await fetch(providerUrl, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(17000),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model,
          ...completionOptions,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: message.trim() },
          ],
        }),
      })
      if (!response.ok) {
        await response.body?.cancel()
        throw new Error('Model provider returned an error')
      }
      const { choices } = await response.json()
      const answer = choices?.[0]?.message?.content
      if (typeof answer !== 'string' || !answer.trim()) throw new Error('Empty model response')
      return { answer }
    } catch {
      throw new HttpError(502, 'Провайдер модели не вернул ответ.')
    }
  },
})

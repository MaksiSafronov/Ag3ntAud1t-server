import { auditResult, isScenarioId } from '../shared/scenarios.mts'
import { endpoint, HttpError } from './http.mjs'
import { studyQuestion } from './study-question.mjs'

const agentUrl = endpoint(process.env.AGENT_URL, 'AGENT_URL')
const agentHeaders = { 'Content-Type': 'application/json' }
if (process.env.AGENT_TOKEN) agentHeaders.Authorization = `Bearer ${process.env.AGENT_TOKEN}`

let inFlight = 0

export function validate(input) {
  if (!isScenarioId(input.scenario) || typeof input.endpoint !== 'string' || typeof input.simulateError !== 'boolean') {
    throw new HttpError(400, 'Укажите сценарий, эндпоинт и режим прогона.')
  }
  let requestedUrl
  try {
    requestedUrl = endpoint(input.endpoint, 'endpoint')
  } catch {
    throw new HttpError(400, 'Укажите корректный HTTPS-адрес учебного агента.')
  }
  if (requestedUrl !== agentUrl) throw new HttpError(400, 'Этот адрес учебного агента не настроен на сервере.')
}

export async function execute(input) {
  if (input.simulateError) throw new HttpError(409, 'Имитированный сбой.')
  if (inFlight >= 4) throw new HttpError(429, 'Сервис занят. Повторите проверку позже.')

  inFlight++
  let agentStatus
  try {
    const response = await fetch(agentUrl, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(22000),
      headers: agentHeaders,
      body: JSON.stringify({ message: studyQuestion }),
    })
    agentStatus = response.status
    await response.body?.cancel()
    if (!response.ok) throw new Error('Study agent returned an error')
  } catch {
    throw new HttpError(502, 'Учебный агент не ответил успешно. Повторите проверку.')
  } finally {
    inFlight--
  }

  const { checks, findings } = auditResult(input.scenario)
  return { mode: 'mock', agentStatus, checks, findings }
}

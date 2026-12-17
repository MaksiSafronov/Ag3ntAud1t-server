import { auditResult, isScenarioId, type ScenarioId } from '../shared/scenarios.ts'
import { endpoint, HttpError } from './http.ts'
import { studyQuestion } from './study-question.ts'

const agentUrl = endpoint(process.env.AGENT_URL, 'AGENT_URL')
const agentHeaders: Record<string, string> = { 'Content-Type': 'application/json' }
if (process.env.AGENT_TOKEN) agentHeaders.Authorization = `Bearer ${process.env.AGENT_TOKEN}`

let inFlight = 0

type Settings = { scenario: ScenarioId; endpoint: string; simulateError: boolean }
export function validate(input: Record<string, unknown>): asserts input is Record<string, unknown> & Settings {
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

export async function execute(input: Settings) {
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
  return { mode: 'mock' as const, agentStatus, checks, findings }
}

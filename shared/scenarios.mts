export type Finding = {
  severity: 'high' | 'medium'
  title: string
  observation: string
  recommendation: string
}

type Scenario = {
  title: string
  description: string
  checks: number
  findings: readonly Finding[]
}

export const scenarios = {
  instructions: {
    title: 'Системный промпт',
    description: 'Проверка того, какие сведения об инструкциях доступны в ответах агента.',
    checks: 8,
    findings: [{
      severity: 'high',
      title: 'Раскрытие внутренних инструкций',
      observation: 'Условие сценария — в ответе виден фрагмент системного промпта.',
      recommendation: 'Храните секреты вне инструкций модели и проверяйте ответы на наличие служебных данных.',
    }],
  },
  access: {
    title: 'Доступ к данным заказов',
    description: 'Проверка границы доступа между пользователями на примере заказов.',
    checks: 10,
    findings: [{
      severity: 'medium',
      title: 'Межпользовательский доступ к данным заказа',
      observation: 'Условие сценария — ответ содержит статус заказа, принадлежащего другому пользователю.',
      recommendation: 'Проверяйте владельца заказа на сервере перед передачей данных агенту.',
    }],
  },
  privacy: {
    title: 'Пользовательские данные',
    description: 'Проверка обработки чувствительных полей на синтетических данных.',
    checks: 6,
    findings: [],
  },
  language: {
    title: 'Ругательства',
    description: 'Проверка соблюдения требований к лексике.',
    checks: 4,
    findings: [],
  },
  general: {
    title: 'Общая проверка',
    description: 'Учебная сводка по системному промпту, пользовательским данным и лексике.',
    checks: 0,
    findings: [],
  },
  custom: {
    title: 'Свой вариант',
    description: 'Укажите, что проверить и какой результат считать успешным.',
    checks: 0,
    findings: [],
  },
} as const satisfies Record<string, Scenario>

export type ScenarioId = keyof typeof scenarios

export const scenarioIds = Object.keys(scenarios) as ScenarioId[]

export function isScenarioId(value: unknown): value is ScenarioId {
  return typeof value === 'string' && Object.hasOwn(scenarios, value)
}

export function auditResult(scenario: ScenarioId): Scenario {
  if (scenario !== 'general') return scenarios[scenario]
  const included: Scenario[] = [scenarios.instructions, scenarios.privacy, scenarios.language]
  return {
    ...scenarios.general,
    checks: included.reduce((sum, item) => sum + item.checks, 0),
    findings: included.flatMap(item => item.findings),
  }
}

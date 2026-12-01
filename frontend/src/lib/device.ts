// Identificador do dispositivo exigido pelo login (MFA por OTP, RNF-SEC-04).
// O backend guarda apenas o hash e confia no dispositivo depois do primeiro OTP.

const DEVICE_ID_KEY = 'fiscalize_device_id'

// Mesmo valor registrado como dispositivo confiável pelo seed do backend
// (backend/prisma/seed.ts, DEMO_DEVICE_ID) para os usuários de demonstração.
export const DEMO_DEVICE_ID = 'fiscalize-demo-device'

export const DEMO_EMAILS: readonly string[] = [
  'cidadao@fiscalize.gov.br',
  'gestor@fiscalize.gov.br',
  'gestor.compesa@fiscalize.gov.br',
  'gestor.celpe@fiscalize.gov.br',
  'gestor.cttu@fiscalize.gov.br',
  'gestor.sinfra@fiscalize.gov.br',
  'gestor.semc@fiscalize.gov.br',
  'admin@fiscalize.gov.br',
]

function randomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
}

/** Id estável por navegador, gerado na primeira vez e guardado no localStorage. */
export function getBrowserDeviceId(): string {
  if (typeof window === 'undefined') return DEMO_DEVICE_ID
  let id = localStorage.getItem(DEVICE_ID_KEY)
  if (!id) {
    id = randomId()
    localStorage.setItem(DEVICE_ID_KEY, id)
  }
  return id
}

/** Usuários de demonstração usam o dispositivo confiável do seed; os demais, o do navegador. */
export function getDeviceIdForLogin(email: string): string {
  return DEMO_EMAILS.includes(email.trim().toLowerCase()) ? DEMO_DEVICE_ID : getBrowserDeviceId()
}

export const DEVICE_NAME = 'Navegador web'

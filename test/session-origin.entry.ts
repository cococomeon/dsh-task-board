/**
 * Regression: a card created from the board UI must NOT record a session.
 *
 * What this pins down: the browser used to stamp `createdBySessionId` from
 * whatever session the main view happened to show (`sessions.current()`), so a
 * card typed into the board was "created by" an unrelated conversation. The
 * Host's turn binder treats every `createdBySessionId` as permission to move a
 * card, so that guessed stamp let that conversation drag the card into
 * `running`. The association must always be an EXPLICIT call relation:
 *
 * - a Host-side initiator (a model creating the card from inside a session), or
 * - an input the caller asserted, or
 * - the session that actually executed the card (`executions[i].sessionId`).
 *
 * The main view is an input to NOTHING here.
 */
import assert from 'node:assert/strict'
import { BoardController, type TaskBoardTransport } from '../src/core/controller.ts'
import type { TaskStore } from '../src/core/store.ts'
import type { TaskBoardAction } from '../src/protocol.ts'
import { bindingCandidates } from '../src/core/session-binding.ts'
import { createTask } from '../src/core/tasks.ts'

const SESSION = 'session-734a600e-1111-2222-3333-444455556666'
const NOW = 1797238876269

function memoryStore(): TaskStore {
  let rows: ReturnType<TaskStore['load']> = []
  return {
    load: () => rows,
    save: (tasks) => { rows = [...tasks] },
    clear: () => { rows = [] },
  }
}

const sessionFace = (current: string | undefined) => ({
  current: () => current,
  open: () => {},
  subscribe: () => () => {},
})

// --- A: the legacy in-memory path does not stamp the main-view session -------
{
  const controller = new BoardController({
    store: memoryStore(),
    sessions: sessionFace(SESSION),
    now: () => NOW,
    uuid: () => 'card-a',
  })
  controller.start()
  const task = await controller.createTaskConfirmed({ title: 'A', description: '', prompt: '' })
  assert.equal(task?.createdBySessionId, undefined, 'a board-created card recorded a session')
  console.log('A ok  board create with a main-view session -> createdBySessionId is absent')
}

// --- B: the create action on the wire carries no session either --------------
{
  const sent: TaskBoardAction[] = []
  const transport: TaskBoardTransport = {
    bootstrap: async () => { throw new Error('offline') },
    state: async () => { throw new Error('offline') },
    action: async (action) => { sent.push(action); throw new Error('offline') },
    subscribe: () => () => {},
  }
  const controller = new BoardController({
    store: memoryStore(),
    sessions: sessionFace(SESSION),
    now: () => NOW,
    uuid: () => 'card-b',
    transport,
  })
  controller.start()
  await controller.createTaskConfirmed({ title: 'B', description: '', prompt: '' })
  const created = sent.find(action => action.kind === 'create')
  assert.ok(created !== undefined, 'no create action reached the transport')
  assert.equal('createdBySessionId' in created.input, false, 'the create action asserted a session')
  console.log('B ok  wire create input has no createdBySessionId')
}

// --- C: an explicitly asserted session still passes through ------------------
{
  const sent: TaskBoardAction[] = []
  const transport: TaskBoardTransport = {
    bootstrap: async () => { throw new Error('offline') },
    state: async () => { throw new Error('offline') },
    action: async (action) => { sent.push(action); throw new Error('offline') },
    subscribe: () => () => {},
  }
  const controller = new BoardController({
    store: memoryStore(),
    sessions: sessionFace(undefined),
    now: () => NOW,
    uuid: () => 'card-c',
    transport,
  })
  controller.start()
  await controller.createTaskConfirmed({
    title: 'C', description: '', prompt: '', createdBySessionId: SESSION,
  })
  const created = sent.find(action => action.kind === 'create')
  assert.ok(created !== undefined, 'no create action reached the transport')
  assert.equal(created.input.createdBySessionId, SESSION, 'an explicit session was dropped')
  console.log('C ok  an explicitly asserted session is forwarded untouched')
}

// --- D: an unlinked card is not a binding candidate, a linked one is ---------
{
  const unlinked = createTask({ title: 'D1', description: '', prompt: '' }, NOW, 'card-d1')
  assert.deepEqual(bindingCandidates([unlinked], SESSION), [],
    'a card with no explicit relation became a binding candidate')
  const linked = createTask({ title: 'D2', description: '', prompt: '', createdBySessionId: SESSION }, NOW, 'card-d2')
  assert.deepEqual(bindingCandidates([linked], SESSION).map(card => card.task.id), ['card-d2'],
    'an explicitly linked card is missing from the candidates')
  console.log('D ok  only explicit relations become binding candidates')
}

console.log('session-origin: PASS')

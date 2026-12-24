import { request } from './api'
export type Task = {
  id: string
  kind: 'daily' | 'weekly' | 'special' | 'tutorial' | 'seasonal'
  title: string
  description: string
  target: number
  progress: number
  rewardLux: number
  rewardXp: number
  claimed: boolean
  available: boolean
  periodStart: string
}
export type TasksResponse = { tasks: Task[]; resetsAt: string }
export type TaskClaimResponse = { tasks: Task[]; state: import('./api').State }
export const taskApi = {
  list: () => request<TasksResponse>('tasks'),
  claim: (taskId: string) =>
    request<TaskClaimResponse>('claim_task', { taskId }),
}

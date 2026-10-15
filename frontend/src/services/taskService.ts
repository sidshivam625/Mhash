import { VerificationTask } from '../types/task';
import { MOCK_TASKS } from '../mocks/tasks.mock';
import { simulateNetworkDelay, ApiResponse } from './apiClient';

let tasksDatabase = [...MOCK_TASKS];

export const taskService = {
  async getTasks(incidentId?: string): Promise<ApiResponse<VerificationTask[]>> {
    let list = tasksDatabase;
    if (incidentId) {
      list = list.filter((t) => t.incidentId === incidentId);
    }
    return simulateNetworkDelay([...list]);
  },

  async createTask(newTask: Omit<VerificationTask, 'id' | 'createdAt'>): Promise<ApiResponse<VerificationTask>> {
    const created: VerificationTask = {
      ...newTask,
      id: `task-gen-${Date.now()}`,
      createdAt: new Date().toISOString()
    };
    tasksDatabase = [created, ...tasksDatabase];
    return simulateNetworkDelay(created);
  },

  async updateTaskStatus(taskId: string, status: VerificationTask['status']): Promise<ApiResponse<VerificationTask | null>> {
    const idx = tasksDatabase.findIndex((t) => t.id === taskId);
    if (idx === -1) return simulateNetworkDelay(null);
    const updated = { ...tasksDatabase[idx], status } as VerificationTask;
    tasksDatabase[idx] = updated;
    return simulateNetworkDelay(updated);
  }
};

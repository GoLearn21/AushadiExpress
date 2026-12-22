/** Sends the rows that `notify` wrote, in batches, through whichever provider each needs. */
import type { Job } from "../jobs.js";
export const messageJobs: Job[] = [];

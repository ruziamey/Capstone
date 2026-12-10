export default {
  async fetch(request, env) {
    return env.JEOL_WORKER.fetch(request);
  }
};

/** T277-410 측정용 갈래. 비어 있으면 main과 같은 SQL이다. values: DB가 확인할 값을 서버가 보낸다. json: 그 값을 한 인자로 보낸다. */
export const snapshotWrite = process.env.PERF_SNAPSHOT_WRITE || null;

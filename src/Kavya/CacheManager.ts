export class CacheManager {
    private data = new Map<string, { time: number; value: any }>();
    getCachedData(key: string) {
        const now = Date.now();
        for (const [id, entry] of this.data) if (now - entry.time >= 180000) this.data.delete(id);
        return this.data.get(key)?.value;
    }
    setCachedData(key: string, value: any) {
        this.data.set(key, { time: Date.now(), value });
        if (this.data.size > 100) this.data.delete(this.data.keys().next().value!);
    }
}

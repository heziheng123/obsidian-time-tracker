type EventHandler = (...args: any[]) => void;

interface WeakEventHandler {
    handler: EventHandler;
    id: string;
}

export class EventEmitter {
    private events: Map<string, WeakEventHandler[]> = new Map();
    private handlerCounter = 0;

    /**
     * 注册事件监听器
     * @param event 事件名称
     * @param handler 处理函数
     * @returns 处理器 ID，用于取消订阅
     */
    on(event: string, handler: EventHandler): string {
        if (!this.events.has(event)) {
            this.events.set(event, []);
        }
        
        const id = `${event}-${++this.handlerCounter}`;
        const weakHandler: WeakEventHandler = {
            handler,
            id
        };
        
        this.events.get(event)!.push(weakHandler);
        return id;
    }

    /**
     * 移除事件监听器
     * @param event 事件名称
     * @param handlerOrId 处理函数或处理器 ID
     */
    off(event: string, handlerOrId: EventHandler | string): void {
        const handlers = this.events.get(event);
        if (!handlers) return;

        if (typeof handlerOrId === 'string') {
            // 通过 ID 移除
            const index = handlers.findIndex(h => h.id === handlerOrId);
            if (index !== -1) {
                handlers.splice(index, 1);
            }
        } else {
            // 通过函数引用移除
            const index = handlers.findIndex(h => h.handler === handlerOrId);
            if (index !== -1) {
                handlers.splice(index, 1);
            }
        }

        // 清理空数组
        if (handlers.length === 0) {
            this.events.delete(event);
        }
    }

    /**
     * 触发事件
     * @param event 事件名称
     * @param args 参数
     */
    emit(event: string, ...args: any[]): void {
        const handlers = this.events.get(event);
        if (!handlers) return;

        // 复制一份以避免在处理过程中修改
        const handlersCopy = [...handlers];
        
        for (const weakHandler of handlersCopy) {
            try {
                weakHandler.handler(...args);
            } catch (error) {
                console.error(`Error in event handler for ${event}:`, error);
            }
        }
    }

    /**
     * 移除所有监听器
     */
    clear(): void {
        this.events.clear();
    }

    /**
     * 获取某个事件的监听器数量
     */
    listenerCount(event: string): number {
        const handlers = this.events.get(event);
        if (!handlers) return 0;
        return handlers.length;
    }

    /**
     * 获取所有事件名称
     */
    eventNames(): string[] {
        return Array.from(this.events.keys());
    }
}

export const globalEvents = new EventEmitter();

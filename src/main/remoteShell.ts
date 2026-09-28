export function quoteRemoteArgument(value: string): string {
    if (typeof value !== 'string' || /[\0\r\n]/.test(value)) {
        throw new Error('Remote paths must be single-line strings')
    }
    return `'${value.replace(/'/g, `'\\''`)}'`
}

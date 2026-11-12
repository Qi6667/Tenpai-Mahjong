declare module '@kobalab/majiang-core' {
  interface Hand {
    menqian: boolean;
    lizhi: boolean;
    _zimo: string | null;
    clone(): Hand;
    zimo(tile: string): Hand;
    dapai(tile: string): Hand;
    gang(meld: string): Hand;
    get_dapai(check?: boolean): string[] | null;
    get_chi_mianzi(tile: string, check?: boolean): string[] | null;
    get_peng_mianzi(tile: string): string[] | null;
    get_gang_mianzi(tile?: string): string[] | null;
  }
  interface Hule {
    hupai?: { name: string; fanshu: number | string }[];
    fu: number;
    fanshu?: number;
    damanguan?: number;
    defen: number;
  }
  const core: {
    Shoupai: { fromString(notation: string): Hand };
    rule(options?: Record<string, unknown>): Record<string, unknown>;
    Util: {
      xiangting(hand: Hand): number;
      tingpai(hand: Hand): string[] | null;
      hule(hand: Hand, tile: null, param: unknown): Hule | undefined;
      hule_param(param: Record<string, unknown>): unknown;
      hule_mianzi(hand: Hand, tile: string): unknown[];
    };
  };
  export default core;
}

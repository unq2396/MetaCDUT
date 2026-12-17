// ============================================================
// 高德地图坐标转换工具（GCJ-02 火星坐标 ↔ WGS-84）
// 模型数据来自 mipmap（WGS84/ECEF），高德 API 返回 GCJ-02，
// 两者偏差数百米，渲染前必须转换。
// ============================================================

const AMAP_UTILS = (() => {
    // WGS84 椭球参数
    const a = 6378245.0;
    const ee = 0.00669342162296594323;

    function outOfChina(lng, lat) {
        return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
    }

    function transformLat(x, y) {
        let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
        ret += (20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0 / 3.0;
        ret += (20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin(y / 3.0 * Math.PI)) * 2.0 / 3.0;
        ret += (160.0 * Math.sin(y / 12.0 * Math.PI) + 320 * Math.sin(y * Math.PI / 30.0)) * 2.0 / 3.0;
        return ret;
    }

    function transformLng(x, y) {
        let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
        ret += (20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0 / 3.0;
        ret += (20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin(x / 3.0 * Math.PI)) * 2.0 / 3.0;
        ret += (150.0 * Math.sin(x / 12.0 * Math.PI) + 300.0 * Math.sin(x / 30.0 * Math.PI)) * 2.0 / 3.0;
        return ret;
    }

    /** WGS84 → GCJ-02（高德坐标） */
    function wgs84ToGcj02(lng, lat) {
        if (outOfChina(lng, lat)) return [lng, lat];
        let dLat = transformLat(lng - 105.0, lat - 35.0);
        let dLng = transformLng(lng - 105.0, lat - 35.0);
        const radLat = lat / 180.0 * Math.PI;
        let magic = Math.sin(radLat);
        magic = 1 - ee * magic * magic;
        const sqrtMagic = Math.sqrt(magic);
        dLat = (dLat * 180.0) / ((a * (1 - ee)) / (magic * sqrtMagic) * Math.PI);
        dLng = (dLng * 180.0) / (a / sqrtMagic * Math.cos(radLat) * Math.PI);
        return [lng + dLng, lat + dLat];
    }

    /** GCJ-02 → WGS84（高德坐标 → 模型坐标） */
    function gcj02ToWgs84(lng, lat) {
        if (outOfChina(lng, lat)) return [lng, lat];
        let dLat = transformLat(lng - 105.0, lat - 35.0);
        let dLng = transformLng(lng - 105.0, lat - 35.0);
        const radLat = lat / 180.0 * Math.PI;
        let magic = Math.sin(radLat);
        magic = 1 - ee * magic * magic;
        const sqrtMagic = Math.sqrt(magic);
        dLat = (dLat * 180.0) / ((a * (1 - ee)) / (magic * sqrtMagic) * Math.PI);
        dLng = (dLng * 180.0) / (a / sqrtMagic * Math.cos(radLat) * Math.PI);
        return [lng - dLng, lat - dLat];
    }

    /** 批量转换 POI 数组：[{name, lng, lat, ...}] → 追加 wgsLng/wgsLat */
    function convertPoiArray(pois) {
        return pois.map(p => {
            const [wLng, wLat] = gcj02ToWgs84(p.lng, p.lat);
            return { ...p, wgsLng: wLng, wgsLat: wLat };
        });
    }

    return { wgs84ToGcj02, gcj02ToWgs84, convertPoiArray };
})();

if (typeof window !== 'undefined') {
    window.AMAP_UTILS = AMAP_UTILS;
}

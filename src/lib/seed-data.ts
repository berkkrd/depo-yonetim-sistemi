/**
 * Başlangıç veri seti — tek kaynak.
 * - Yerel Mod: src/lib/seed.ts bu veriyi applyMovement ile snapshot'a çevirir.
 * - Supabase: `node scripts/generate-seed-sql.ts` aynı veriden supabase/seed.sql üretir.
 * Bu dosya çalışma zamanında hiçbir şey import etmemelidir (yalnızca `import type`),
 * çünkü Node tarafından doğrudan çalıştırılır.
 */
import type { DefaultCategoryKey, Role, Unit } from "./domain/constants";

export type LocationCode = "MRK" | "D1" | "D2" | "D3";

export interface SeedLocation {
  code: LocationCode;
  name: string;
  shortName: string;
  description: string;
  sortOrder: number;
}

export interface SeedPersonnel {
  fullName: string;
  title: string;
  role: Role;
}

export interface SeedProduct {
  sku: string;
  name: string;
  brand: string;
  model: string;
  category: DefaultCategoryKey;
  unit: Unit;
  /** Seed ürünlerinin tümünde kritik stok uyarısı açıktır (en az 1). */
  criticalThreshold: number;
  unitCost: number | null;
  description?: string;
  /** Adet bazlı ürünlerde açılış stoğu. */
  stock?: Partial<Record<LocationCode, number>>;
  /** Seri numaralı ürünlerde lokasyondaki cihazlar (varlığı = seri takibi). */
  serials?: Partial<Record<LocationCode, string[]>>;
}

export const SEED_OPENING_NOTE = "Açılış stoku (başlangıç verisi)";
export const SEED_OPENING_REFERENCE = "ACILIS-2026";

export const SEED_LOCATIONS: SeedLocation[] = [
  { code: "MRK", name: "Merkez Dolap", shortName: "Merkez Dolap", description: "Kilitli merkez dolap; hızlı erişim yedekleri ve sarf malzeme", sortOrder: 1 },
  { code: "D1", name: "Depo 1", shortName: "Depo 1", description: "Harici depo", sortOrder: 2 },
  { code: "D2", name: "Depo 2", shortName: "Depo 2", description: "Harici depo", sortOrder: 3 },
  { code: "D3", name: "Depo 3", shortName: "Depo 3", description: "Harici depo", sortOrder: 4 },
];

/** Rol hesapları — Personel sayfasından gerçek isimlerle güncellenmelidir. */
export const SEED_PERSONNEL: SeedPersonnel[] = [
  { fullName: "Sistem Yöneticisi", title: "Yönetici", role: "admin" },
  { fullName: "Depo Sorumlusu", title: "Depo ve Lojistik", role: "warehouse" },
  { fullName: "Raporlama Kullanıcısı", title: "Görüntüleyici", role: "viewer" },
];

export const SEED_PRODUCTS: SeedProduct[] = [
  // --- Sunucu & Depolama -----------------------------------------------------
  {
    sku: "STK-SV-0001", name: "Rack Sunucu 2U", brand: "Dell", model: "PowerEdge R760",
    category: "server_storage", unit: "adet", criticalThreshold: 1, unitCost: 420000,
    description: "2x Xeon Silver 4510, 128 GB RAM, 2x 480 GB SSD boot, iDRAC9 Enterprise",
    serials: { D1: ["8F2KQ73", "8F2KR73"], D2: ["9G4LT83"] },
  },
  {
    sku: "STK-SV-0002", name: "Rack Sunucu 2U", brand: "HPE", model: "ProLiant DL380 Gen11",
    category: "server_storage", unit: "adet", criticalThreshold: 1, unitCost: 395000,
    description: "2x Xeon Silver 4416+, 96 GB RAM, iLO Advanced",
    serials: { D1: ["CZJ3410K7P", "CZJ3410K8R"] },
  },
  {
    sku: "STK-SV-0003", name: "NAS Depolama Ünitesi 2U", brand: "Synology", model: "RackStation RS2423RP+",
    category: "server_storage", unit: "adet", criticalThreshold: 1, unitCost: 165000,
    description: "12 yuva, yedekli güç kaynağı, 10GbE",
    serials: { D2: ["23B0QRR8K4521"] },
  },
  {
    sku: "STK-SV-0004", name: "Enterprise HDD 20 TB SAS", brand: "Seagate", model: "Exos X20 ST20000NM002D",
    category: "server_storage", unit: "adet", criticalThreshold: 6, unitCost: 14500,
    stock: { MRK: 4, D1: 12 },
  },
  {
    sku: "STK-SV-0005", name: "Enterprise SSD 1.92 TB SATA", brand: "Samsung", model: "PM893 MZ7L31T9HBLT",
    category: "server_storage", unit: "adet", criticalThreshold: 4, unitCost: 9800,
    stock: { MRK: 6, D1: 4 },
  },
  {
    sku: "STK-SV-0006", name: "Sunucu Belleği 32 GB DDR5 RDIMM 4800", brand: "Samsung", model: "M321R4GA3BB6-CQK",
    category: "server_storage", unit: "adet", criticalThreshold: 8, unitCost: 6200,
    stock: { MRK: 8, D1: 8 },
  },

  // --- Ağ Ekipmanı -------------------------------------------------------------
  {
    sku: "STK-AG-0001", name: "Firewall (NGFW)", brand: "Fortinet", model: "FortiGate 100F",
    category: "network", unit: "adet", criticalThreshold: 1, unitCost: 185000,
    serials: { MRK: ["FG100FTK23001842"], D1: ["FG100FTK23002217", "FG100FTK23002219"] },
  },
  {
    sku: "STK-AG-0002", name: "Firewall (Şube)", brand: "Fortinet", model: "FortiGate 60F",
    category: "network", unit: "adet", criticalThreshold: 2, unitCost: 52000,
    serials: { D1: ["FGT60FTK23094410", "FGT60FTK23094415", "FGT60FTK23094421"], D2: ["FGT60FTK23101187"] },
  },
  {
    sku: "STK-AG-0003", name: "Omurga Switch 48 Port PoE+", brand: "Cisco", model: "Catalyst C9300-48P-E",
    category: "network", unit: "adet", criticalThreshold: 1, unitCost: 310000,
    serials: { D1: ["FOC2731L0AB", "FOC2731L0AD"], D2: ["FOC2744X1QZ", "FOC2744X1R2"] },
  },
  {
    sku: "STK-AG-0004", name: "Erişim Switch 24 Port PoE+", brand: "Cisco", model: "Catalyst C9200L-24P-4G-E",
    category: "network", unit: "adet", criticalThreshold: 2, unitCost: 98000,
    serials: { MRK: ["JAE27450FKM"], D2: ["JAE27450FKP", "JAE27450FKR", "JAE27450FKT"], D3: ["JAE27512A0C"] },
  },
  {
    sku: "STK-AG-0005", name: "Kablosuz Erişim Noktası Wi-Fi 6", brand: "HPE Aruba", model: "Instant On AP25",
    category: "network", unit: "adet", criticalThreshold: 4, unitCost: 14800,
    serials: {
      MRK: ["CNR5KD0142", "CNR5KD0147"],
      D3: ["CNR5KD0311", "CNR5KD0312", "CNR5KD0318", "CNR5KD0320", "CNR5KD0325", "CNR5KD0329"],
    },
  },
  {
    sku: "STK-AG-0006", name: "Kablosuz Erişim Noktası Wi-Fi 6", brand: "Ubiquiti", model: "UniFi U6-Pro",
    category: "network", unit: "adet", criticalThreshold: 4, unitCost: 8900,
    serials: { D3: ["F4E2C6A1B2C3", "F4E2C6A1B2D9", "F4E2C6A1B3E1"] },
  },
  {
    sku: "STK-AG-0007", name: "Kenar Router", brand: "MikroTik", model: "CCR2004-16G-2S+",
    category: "network", unit: "adet", criticalThreshold: 1, unitCost: 21500,
    serials: { D2: ["HEF08N2Q4KT"] },
  },
  {
    sku: "STK-AG-0008", name: "SFP+ 10G SR Modül (850 nm, MM)", brand: "Cisco", model: "SFP-10G-SR",
    category: "network", unit: "adet", criticalThreshold: 20, unitCost: 1350,
    stock: { MRK: 12, D1: 30 },
  },
  {
    sku: "STK-AG-0009", name: "SFP 1G LX Modül (1310 nm, SM)", brand: "Cisco", model: "GLC-LH-SMD",
    category: "network", unit: "adet", criticalThreshold: 10, unitCost: 850,
    stock: { MRK: 4, D1: 10 },
  },
  {
    sku: "STK-AG-0010", name: "SFP28 25G SR Modül", brand: "FS", model: "SFP28-25GSR-85",
    category: "network", unit: "adet", criticalThreshold: 4, unitCost: 3400,
    stock: { D1: 6 },
  },
  {
    sku: "STK-AG-0011", name: "DAC Kablo SFP+ 10G 3 m", brand: "FS", model: "SFPP-PC03",
    category: "network", unit: "adet", criticalThreshold: 6, unitCost: 1100,
  },

  // --- Güç & UPS ---------------------------------------------------------------
  {
    sku: "STK-GU-0001", name: "Online UPS 3000 VA Rack 2U", brand: "APC", model: "Smart-UPS SRT3000RMXLI",
    category: "power", unit: "adet", criticalThreshold: 1, unitCost: 98000,
    serials: { D2: ["AS2318123456", "AS2318123461"], D3: ["AS2402190044"] },
  },
  {
    sku: "STK-GU-0002", name: "Line-Interactive UPS 1500 VA", brand: "APC", model: "Back-UPS Pro BR1500GI",
    category: "power", unit: "adet", criticalThreshold: 2, unitCost: 14500,
    serials: { MRK: ["3B2317X40112"], D3: ["3B2317X40187", "3B2317X40190", "3B2317X40203"] },
  },
  {
    sku: "STK-GU-0003", name: "Rack PDU 1U 8x C13", brand: "APC", model: "AP6015A",
    category: "power", unit: "adet", criticalThreshold: 4, unitCost: 2900,
    stock: { D2: 10, D3: 6 },
  },
  {
    sku: "STK-GU-0004", name: "UPS Aküsü 12 V 9 Ah", brand: "Yuasa", model: "NP9-12",
    category: "power", unit: "adet", criticalThreshold: 20, unitCost: 950,
    stock: { D2: 8, D3: 16 },
  },

  // --- Kablo & Bağlantı --------------------------------------------------------
  {
    sku: "STK-KB-0001", name: "Cat6A U/FTP LSZH Kablo (500 m makara)", brand: "Legrand", model: "LCS3 Cat6A U/FTP",
    category: "cabling", unit: "makara", criticalThreshold: 2, unitCost: 16500,
    stock: { D1: 4, D3: 2 },
  },
  {
    sku: "STK-KB-0002", name: "Cat6 Patch Kablo 2 m", brand: "Nexans", model: "LANmark-6 U/UTP",
    category: "cabling", unit: "adet", criticalThreshold: 50, unitCost: 85,
    stock: { MRK: 40, D1: 120 },
  },
  {
    sku: "STK-KB-0003", name: "Cat6 Patch Kablo 0,5 m", brand: "Nexans", model: "LANmark-6 U/UTP",
    category: "cabling", unit: "adet", criticalThreshold: 40, unitCost: 55,
    stock: { MRK: 24, D1: 60 },
  },
  {
    sku: "STK-KB-0004", name: "Fiber Patch Kablo LC-LC OM4 Dubleks 3 m", brand: "Corning", model: "OM4 LC-LC",
    category: "cabling", unit: "adet", criticalThreshold: 20, unitCost: 420,
    stock: { MRK: 10, D1: 36 },
  },
  {
    sku: "STK-KB-0005", name: "Fiber Patch Kablo LC-SC OS2 Dubleks 5 m", brand: "Corning", model: "OS2 LC-SC",
    category: "cabling", unit: "adet", criticalThreshold: 10, unitCost: 380,
    stock: { D1: 8 },
  },
  {
    sku: "STK-KB-0006", name: "Fiber Optik Kablo 12 Core OS2 Dış Ortam", brand: "Prysmian", model: "Loose Tube 12F SM",
    category: "cabling", unit: "metre", criticalThreshold: 500, unitCost: 38,
    stock: { D3: 1850 },
  },
  {
    sku: "STK-KB-0007", name: "RJ45 Cat6A Ekranlı Konnektör (100'lü kutu)", brand: "Legrand", model: "STP Cat6A RJ45",
    category: "cabling", unit: "kutu", criticalThreshold: 4, unitCost: 1650,
    stock: { MRK: 3, D3: 6 },
  },
  {
    sku: "STK-KB-0008", name: "Güç Kablosu C13-C14 1,8 m", brand: "Generic", model: "C13-C14 1.8m",
    category: "cabling", unit: "adet", criticalThreshold: 30, unitCost: 120,
    stock: { D2: 60 },
  },

  // --- Son Kullanıcı Donanımı --------------------------------------------------
  {
    sku: "STK-SK-0001", name: "Dizüstü Bilgisayar 15,6\"", brand: "Dell", model: "Latitude 5550",
    category: "end_user", unit: "adet", criticalThreshold: 2, unitCost: 58000,
    description: "Core Ultra 5 135U, 16 GB, 512 GB SSD",
    serials: { MRK: ["4QW7HZ3", "4QW8HZ3", "5BX2JZ3"], D1: ["5BX3JZ3", "5BX4JZ3"] },
  },
  {
    sku: "STK-SK-0002", name: "Monitör 24\" FHD", brand: "Dell", model: "P2425H",
    category: "end_user", unit: "adet", criticalThreshold: 2, unitCost: 9800,
    serials: { MRK: ["CN0X6P5WWS7003A1"], D1: ["CN0X6P5WWS7003B4", "CN0X6P5WWS7003B7", "CN0X6P5WWS7003C2", "CN0X6P5WWS7003C9"] },
  },
  {
    sku: "STK-SK-0003", name: "Klavye + Mouse Seti (TR Q)", brand: "Logitech", model: "MK295",
    category: "end_user", unit: "adet", criticalThreshold: 5, unitCost: 1150,
    stock: { MRK: 8 },
  },
  {
    sku: "STK-SK-0004", name: "USB-C Dock İstasyonu", brand: "Dell", model: "WD19S 130W",
    category: "end_user", unit: "adet", criticalThreshold: 3, unitCost: 7400,
    stock: { MRK: 4 },
  },

  // --- Saha / Kurulum Malzemesi ------------------------------------------------
  {
    sku: "STK-SH-0001", name: "42U Kabinet Rack 800x1000", brand: "Lande", model: "DYNAmic LN-DB42U8010",
    category: "field", unit: "adet", criticalThreshold: 1, unitCost: 42000,
    stock: { D3: 2 },
  },
  {
    sku: "STK-SH-0002", name: "Rack Montaj Kiti (M6 vida + kafes somun, 50'li)", brand: "Lande", model: "LN-CM-M6-50",
    category: "field", unit: "kutu", criticalThreshold: 8, unitCost: 380,
    stock: { MRK: 6, D1: 14 },
  },
  {
    sku: "STK-SH-0003", name: "1U Fırçalı Kablo Düzenleyici", brand: "Lande", model: "LN-CM-1U-BR",
    category: "field", unit: "adet", criticalThreshold: 6, unitCost: 450,
    stock: { D1: 18 },
  },
  {
    sku: "STK-SH-0004", name: "24 Port Modüler Patch Panel 1U (Boş)", brand: "Legrand", model: "LCS3 033561",
    category: "field", unit: "adet", criticalThreshold: 4, unitCost: 2600,
    stock: { D1: 6, D3: 4 },
  },
  {
    sku: "STK-SH-0005", name: "Rack Tipi Fiber Sonlandırma Kutusu 24 LC", brand: "Corning", model: "CCH-01U",
    category: "field", unit: "adet", criticalThreshold: 2, unitCost: 3900,
    stock: { D3: 3 },
  },
  {
    sku: "STK-SH-0006", name: "Duvar Tipi Kabinet 9U", brand: "Lande", model: "NETbox LN-FS09U6045",
    category: "field", unit: "adet", criticalThreshold: 2, unitCost: 7800,
    stock: { D3: 1 },
  },

  // --- Sarf Malzeme ------------------------------------------------------------
  {
    sku: "STK-SR-0001", name: "Cırt Bant (Velcro) 5 m", brand: "Generic", model: "VLC-5M",
    category: "consumable", unit: "adet", criticalThreshold: 10, unitCost: 95,
    stock: { MRK: 15, D1: 30 },
  },
  {
    sku: "STK-SR-0002", name: "Kablo Bağı 200 mm (100'lü)", brand: "Generic", model: "KB-200",
    category: "consumable", unit: "kutu", criticalThreshold: 8, unitCost: 75,
    stock: { MRK: 10, D3: 20 },
  },
  {
    sku: "STK-SR-0003", name: "Etiket Kaseti 24 mm (Beyaz/Siyah)", brand: "Brother", model: "TZe-251",
    category: "consumable", unit: "adet", criticalThreshold: 6, unitCost: 520,
    stock: { MRK: 6 },
  },
  {
    sku: "STK-SR-0004", name: "Fiber Temizleme Kalemi (LC/SC)", brand: "Fluke", model: "NFC-Kit-Pen",
    category: "consumable", unit: "adet", criticalThreshold: 4, unitCost: 690,
    stock: { MRK: 3, D1: 5 },
  },
];

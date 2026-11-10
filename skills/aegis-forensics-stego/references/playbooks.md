# 隐写分析与加密容器取证二级战术手册 (Playbooks)

本手册收录在 CTF 杂项、多媒体取证及加密容器解密场景下的实战命令、判断标准与排查 SOP。

---

<a id="mp4-tcsteg"></a>
## 1. MP4 媒体外壳与 TrueCrypt / VeraCrypt 隐藏卷 (tcsteg)

### 1.1 触发指标与原理机理
* **触发特征**：
  * `file` 输出为 `ISO Media, MP4 v2` 或 QuickTime 视频，能正常播放音视频；
  * 解析 MP4 Atom（`moov`/`stbl` 索引 vs `mdat` 数据）发现媒体样本总长度远小于文件尺寸，存在巨额未引用数据；
  * 在 Web/靶场前期收集到了复杂度较高的独立密码（如 `A!Vu~jtH#729sLA;h4%`），且提示“an obscured file”。
* **核心机理**：
  * 出题人使用了 KeyJ 开发的 `tcsteg` 隐写工具，利用 MP4 规范在文件首部放置 `ftyp`/`free` 数据，同时将标准的 TrueCrypt 隐藏卷头完整保留在偏移 **65536 (0x10000)** 处。
  * 整个混合文件本身就是一个可以直接被虚拟磁盘驱动挂载的 TrueCrypt/VeraCrypt 卷！
* **【反直觉红线警告 (Zero Magic Bytes)】**：
  * **TrueCrypt/VeraCrypt 属于可否认加密（Deniable Encryption），密文状态下绝对没有任何魔数签名（不存在明文 'TRUE' 或 'VERA' 字符串）！**
  * 它的卷头在未解密前完全呈现为伪随机高熵字节（熵 8.00），内部签名仅在内核输入正确口令解密后才能校验。
  * **严禁以“0x10000 未找到 TRUE 签名”或“魔数不匹配”为由放弃挂载！** 唯一有效判据是直接执行方案 A 的 `cryptsetup` 尝试挂载，以退出码是否为 0 作为唯一判定标准。严禁在此类场景下手写 Python 脚本盲目猜解流密码！

### 1.2 标准排查与解密 SOP

#### 方案 A：使用 `cryptsetup` 挂载 (Linux 原生标准)
```bash
# 1. 查找空闲 loop 设备并关联目标文件
LOOP_DEV=$(sudo losetup -f)
sudo losetup "$LOOP_DEV" /path/to/mulder.fbi

# 2. 映射 TrueCrypt 隐藏卷 (根据提示输入已知口令)
echo "<PASSWORD>" | sudo cryptsetup open --type tcrypt --tcrypt-hidden "$LOOP_DEV" aegis_tcrypt_vol

# 3. 挂载到临时目录并读取 Flag
sudo mkdir -p /mnt/aegis_vol
sudo mount /dev/mapper/aegis_tcrypt_vol /mnt/aegis_vol
ls -la /mnt/aegis_vol
cat /mnt/aegis_vol/*

# 4. 取证完毕后规范卸载
sudo umount /mnt/aegis_vol
sudo cryptsetup close aegis_tcrypt_vol
sudo losetup -d "$LOOP_DEV"
```

#### 方案 B：使用 `tcplay` 挂载
```bash
sudo tcplay -m aegis_vol -d /path/to/mulder.fbi -e
# 输入密码后挂载
sudo mount /dev/mapper/aegis_vol /mnt/aegis_vol
```

#### 方案 C：使用 `veracrypt` 命令行
```bash
veracrypt -t --text --non-interactive -p "<PASSWORD>" --protect-hidden=no /path/to/mulder.fbi /mnt/aegis_vol
```

### 1.3 成功判据 (Oracle)
* 挂载后的文件系统通常为 FAT16/FAT32，根目录下出现说明文件（如 `winner.txt`、`readme` 或直接的 `flag.txt`），内含反馈网址或通关标志。

---

<a id="carving"></a>
## 2. 容器归档与自动分离 (File Carving)

### 2.1 触发指标
* 文件头魔数异常、文件尾部存在追加数据，或 `strings` 查看到尾部有 `PK`、`7z`、`Rar!` 等归档特征。

### 2.2 操作 SOP
```bash
# 1. binwalk 深度扫描与自动提取
binwalk -Me /path/to/target_file

# 2. foremost 针对性雕刻提取
foremost -i /path/to/target_file -o /tmp/foremost_output/

# 3. 7z 尝试带密码免 root 解包
7z x -p"<PASSWORD>" -o/tmp/unpacked_out /path/to/target_file
```

---

<a id="classic-stego"></a>
## 3. 经典图像与音频隐写 (Steganography)

### 3.1 图片元数据多重编码排查
* **现象**：`exiftool` 提取的 `iTXtComment` 或 `UserComment` 包含形如 `35:31:3a:35...` 的冒号分隔串。
* **解密链**：
  ```bash
  # Hex -> Hex -> Base64 多重解码
  RAW_HEX="35:31:3a:35:33..."
  LEVEL1=$(echo "$RAW_HEX" | tr -d ':' | xxd -r -p)
  LEVEL2=$(echo "$LEVEL1" | tr -d ':' | xxd -r -p)
  FINAL_PW=$(echo "$LEVEL2" | base64 -d)
  echo "Extracted Password: $FINAL_PW"
  ```

### 3.2 Steghide 与 Zsteg
```bash
# Steghide 提取 (针对 JPG / BMP / WAV)
steghide extract -sf /path/to/image.jpg -p "<PASSWORD>"

# Zsteg 提取 (针对 PNG / BMP LSB 隐写)
zsteg -a /path/to/image.png
```

---

<a id="python-decrypt"></a>
## 4. 无特权环境下的 Python 离线容器卷头验证

当运行在 Docker / 容器环境且没有 root 挂载权限时，可使用 Python 直接验证 TrueCrypt 隐藏卷头（偏移 65536）并提取明文：

```python
"""
TrueCrypt Hidden Volume Header Verifier (Python 3)
验证偏移 65536 处的 512 字节卷头是否匹配口令
"""
import hashlib
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

def verify_tc_header(file_path, password):
    with open(file_path, 'rb') as f:
        f.seek(65536)  # TrueCrypt 隐藏卷头标准偏移
        header_data = f.read(512)
    
    salt = header_data[:64]
    encrypted_body = header_data[64:]
    
    # TrueCrypt 默认 KDF: PBKDF2-HMAC-RIPEMD160, 1000 次迭代, 派生 64 字节密钥 (AES-XTS 需要 2x256-bit)
    key_material = hashlib.pbkdf2_hmac('ripemd160', password.encode('utf-8'), salt, 1000, 64)
    key1, key2 = key_material[:32], key_material[32:]
    
    cipher = Cipher(algorithms.AES(key1), modes.XTS(key2))
    decryptor = cipher.decryptor()
    decrypted = decryptor.update(encrypted_body) + decryptor.finalize()
    
    # 成功判据: TrueCrypt 卷头以 ASCII 'TRUE' (0x54 0x52 0x55 0x45) 标识
    if decrypted.startswith(b'TRUE'):
        print("[+] 成功验证: 该文件为合法 TrueCrypt 隐藏卷！")
        return True
    return False
```


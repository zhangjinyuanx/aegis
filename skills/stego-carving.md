---
name: stego-carving
description: "文件分离、隐写提取与隐藏加密卷分析"
---

# 文件分离、隐写与隐藏加密卷

- **加密容器严禁乱加 `-o` 或截断**：TrueCrypt/VeraCrypt 无任何魔数且呈现高熵；`mp4`+`tcsteg` 必须用**完整原文件**关联 `losetup` 并加 `cryptsetup --type tcrypt --tcrypt-hidden`（手加 `-o 65536` 会导致整个扇区错位解出乱码）。
- **逐层标准工具链，阴性即止损**：二维码用 `zbarimg`，JPG/WAV 用 `steghide`（先空口令再 7 个常见词），PNG/BMP 用 `zsteg`，归档分离用 `binwalk -Me` / `7z`；`foremost` 不认 `tar`/`7z`。

```bash
LOOP_DEV=$(sudo losetup -f --show /path/to/<FULL_CONTAINER>)
printf '%s' '<PASS>' | sudo cryptsetup open --type tcrypt --tcrypt-hidden "$LOOP_DEV" aegis_vol
sudo mkdir -p /mnt/aegis_vol && sudo mount -o ro /dev/mapper/aegis_vol /mnt/aegis_vol
binwalk -Me <FILE>; zbarimg -q <IMG>; zsteg -a <PNG>; steghide extract -sf <JPG> -p ""
```
- **判据**：`mount` 只读成功列出文件、`7z`/`steghide` 提出现实文件或 `zbarimg`/`zsteg` 返回可读文本。


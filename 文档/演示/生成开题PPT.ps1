param([string]$OutputRoot = $PSScriptRoot, [string]$ManifestName = "Aegis-Proposal-内容与讲稿.json")
$ErrorActionPreference = 'Stop'
$manifestPath = Join-Path $OutputRoot $ManifestName
$manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
$baseName = if ($manifest.output_basename) { [string]$manifest.output_basename } else { 'Aegis-Proposal-中文初稿' }
$isEnglish = $manifest.language -eq 'en'
$previewName = if ($isEnglish) { 'English-preview' } else { '预览' }
$buildRoot = Join-Path $OutputRoot ('.aegis-ppt-' + [Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($buildRoot)
$previewDir = Join-Path $buildRoot $previewName
[void][IO.Directory]::CreateDirectory($previewDir)
function Color-Rgb([string]$hex) {
    return [Convert]::ToInt32($hex.Substring(0,2),16) + 256*[Convert]::ToInt32($hex.Substring(2,2),16) + 65536*[Convert]::ToInt32($hex.Substring(4,2),16)
}
$createdApp = $false
$app = $null
$pres = $null
$fitLog = New-Object Collections.Generic.List[Object]
try {
    try { $app = [Runtime.InteropServices.Marshal]::GetActiveObject('PowerPoint.Application') }
    catch { $app = New-Object -ComObject PowerPoint.Application; $createdApp = $true }
    $pres = $app.Presentations.Add(0)
    $pres.PageSetup.SlideWidth = 960
    $pres.PageSetup.SlideHeight = 540
    $slideIndex = 0
    foreach ($data in $manifest.slides) {
        $slideIndex++
        $slide = $pres.Slides.Add($slideIndex,12)
        $slide.Name = ('Aegis-{0:D2}' -f $slideIndex)
        foreach ($item in $data.shapes) {
            if ($item.kind -eq 'rect') {
                $sh = $slide.Shapes.AddShape(1,[single]$item.x,[single]$item.y,[single]$item.w,[single]$item.h)
                $sh.Fill.Solid()
                $sh.Fill.ForeColor.RGB = Color-Rgb $item.color
                if ($item.border) { $sh.Line.ForeColor.RGB = Color-Rgb $item.border; $sh.Line.Weight = 1 }
                else { $sh.Line.Visible = 0 }
            }
            elseif ($item.kind -eq 'line') {
                $sh = $slide.Shapes.AddLine([single]$item.x,[single]$item.y,[single]$item.x2,[single]$item.y2)
                $sh.Line.ForeColor.RGB = Color-Rgb $item.color
                $sh.Line.Weight = 1.75
                $sh.Line.EndArrowheadStyle = 3
                if ($item.both) { $sh.Line.BeginArrowheadStyle = 3 }
            }
            elseif ($item.kind -eq 'text') {
                $sh = $slide.Shapes.AddTextbox(1,[single]$item.x,[single]$item.y,[single]$item.w,[single]$item.h)
                $sh.TextFrame.MarginLeft = 0
                $sh.TextFrame.MarginRight = 0
                $sh.TextFrame.MarginTop = 0
                $sh.TextFrame.MarginBottom = 0
                $sh.TextFrame.WordWrap = -1
                $sh.TextFrame.AutoSize = 0
                $sh.TextFrame.VerticalAnchor = 1
                $tr = $sh.TextFrame.TextRange
                $tr.Text = ([string]$item.text).Replace("`n","`r")
                $tr.Font.Name = 'Microsoft YaHei'
                $tr.Font.NameFarEast = 'Microsoft YaHei'
                $tr.Font.Size = [single]$item.size
                $tr.Font.Color.RGB = Color-Rgb $item.color
                $tr.Font.Bold = $(if ($item.bold) { -1 } else { 0 })
                $tr.ParagraphFormat.SpaceBefore = 0
                $tr.ParagraphFormat.SpaceAfter = 0
                $tr.ParagraphFormat.Alignment = $(if ($item.align -eq 'center') { 2 } elseif ($item.align -eq 'right') { 3 } else { 1 })
                if ($item.url) { $sh.ActionSettings.Item(1).Hyperlink.Address = [string]$item.url }
                # Apply fixed geometry after text and font changes: PowerPoint text boxes can resize on insertion.
                $sh.TextFrame.AutoSize = 0
                $sh.TextFrame2.AutoSize = 0
                $sh.Width = [single]$item.w
                $sh.Height = [single]$item.h
                $sh.Left = [single]$item.x
                $sh.Top = [single]$item.y
                $oldSize = [single]$item.size
                $minSize = [Math]::Min(16,$oldSize)
                while (($tr.BoundHeight -gt $sh.Height+2 -or $tr.BoundWidth -gt $sh.Width+3) -and $tr.Font.Size -gt $minSize) {
                    $tr.Font.Size = [single]($tr.Font.Size - 0.5)
                    $sh.Width = [single]$item.w
                    $sh.Height = [single]$item.h
                }
                if ($tr.BoundHeight -gt $sh.Height+3 -or $tr.BoundWidth -gt $sh.Width+4) {
                    throw ('Text overflow on slide {0}: {1}; bounds {2}x{3}, box {4}x{5}' -f $slideIndex,$item.text,$tr.BoundWidth,$tr.BoundHeight,$sh.Width,$sh.Height)
                }
                if ($tr.Font.Size -lt $oldSize) {
                    $fitLog.Add(@{slide=$slideIndex;text=$item.text;original=$oldSize;fitted=$tr.Font.Size})
                }
            }
        }
        $notes = if ($isEnglish) { 'Suggested duration: ' + $data.minutes + ' minutes.' + "`r`r" + $data.notes } else { '建议用时：' + $data.minutes + ' 分钟。' + "`r`r" + $data.notes }
        $slide.NotesPage.Shapes.Placeholders.Item(2).TextFrame.TextRange.Text = $notes
        Write-Output ('Created slide {0}: {1}' -f $slideIndex,$data.title)
    }
    $pptxPath = Join-Path $buildRoot ($baseName + '.pptx')
    $pdfPath = Join-Path $buildRoot ($baseName + '.pdf')
    $pres.SaveAs($pptxPath,24)
    $pres.SaveCopyAs($pdfPath,32)
    for ($i=1; $i -le $pres.Slides.Count; $i++) {
        $pngPath = Join-Path $previewDir ('slide-{0:D2}.png' -f $i)
        $pres.Slides.Item($i).Export($pngPath,'PNG',1920,1080)
    }
    Add-Type -AssemblyName System.Drawing
    $thumbW=480; $thumbH=270; $labelH=30; $cols=3; $rows=[int][Math]::Ceiling($pres.Slides.Count/3)
    $sheet = New-Object Drawing.Bitmap ($cols*$thumbW),($rows*($thumbH+$labelH))
    $graphics = [Drawing.Graphics]::FromImage($sheet)
    $graphics.Clear([Drawing.Color]::FromArgb(235,241,246))
    $font = New-Object Drawing.Font 'Microsoft YaHei',13
    $brush = New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(21,46,70))
    for ($i=1; $i -le $pres.Slides.Count; $i++) {
        $img = [Drawing.Image]::FromFile((Join-Path $previewDir ('slide-{0:D2}.png' -f $i)))
        $col=($i-1)%3; $row=[int][Math]::Floor(($i-1)/3)
        $graphics.DrawImage($img,($col*$thumbW),($row*($thumbH+$labelH)),$thumbW,$thumbH)
        $graphics.DrawString(('Slide {0}' -f $i),$font,$brush,([single]($col*$thumbW+10)),([single]($row*($thumbH+$labelH)+$thumbH+4)))
        $img.Dispose()
    }
    $sheet.Save((Join-Path $buildRoot $(if ($isEnglish) { $baseName + '-overview.png' } else { 'Aegis-Proposal-总览.png' })),[Drawing.Imaging.ImageFormat]::Png)
    $graphics.Dispose(); $sheet.Dispose(); $font.Dispose(); $brush.Dispose()
    $slideCount = $pres.Slides.Count
    $pres.Close()
    [void][Runtime.InteropServices.Marshal]::ReleaseComObject($pres)
    $pres = $null
    # Save to a new staging directory, then copy closed files. This avoids Office overwriting errors on WSL UNC paths.
    foreach ($f in (Get-ChildItem -LiteralPath $buildRoot -Recurse -File)) {
        $relative = $f.FullName.Substring($buildRoot.Length+1)
        $target = Join-Path $OutputRoot $relative
        [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target))
        [IO.File]::Copy($f.FullName,$target,$true)
    }
    Remove-Item -LiteralPath $buildRoot -Recurse
    $pptxPath = Join-Path $OutputRoot ($baseName + '.pptx')
    $pdfPath = Join-Path $OutputRoot ($baseName + '.pdf')
    $report = @{ slides=$slideCount; mainSlides=12; width=960; height=540; nativePowerPoint=$app.Version; textOverflows=0; fittedText=$fitLog.ToArray(); pptx=$pptxPath; pdf=$pdfPath }
    $report | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $OutputRoot $(if ($isEnglish) { $baseName + '-layout-check.json' } else { '排版检查.json' })) -Encoding UTF8
    Write-Output ('Saved editable PPTX, PDF and previews; slides=' + $slideCount + '; text overflow=0')
}
finally {
    if ($null -ne $pres) { $pres.Close(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($pres) }
    if ($null -ne $app) {
        if ($createdApp -and $app.Presentations.Count -eq 0) { $app.Quit() }
        [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)
    }
}

/* Point editor. Only changed images are passed to the host, never the original URLs. */
;(() => {
  'use strict'
  let instance = 0
  const glyph = {
    picture: 'M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM3 17l5-5 4 4 4-5 5 6M9 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
    upload: 'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
    expand: 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',
    check: 'm5 12 5 5L20 7',
    down: 'm6 9 6 6 6-6',
    undo: 'M4 11h10a5 5 0 0 1 0 10M9 6l-5 5 5 5'
  }
  const icon = (key, size = 16) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${glyph[key]}"/></svg>`
  const labels = { ref: '参考效果图', match: '合格示例', wrong: '错色示例' }
  const fields = {name: ['点位名称', 30], area: ['所属区域', 16], landmark: ['位置地标', 28], hint: ['负责人验收提示', 280]}
  function imageBox(key) {
    const title = labels[key]
    return `<section class="pf-image" data-slot="${key}" aria-label="${title}">
      <input type="file" hidden accept="image/*" aria-label="选择${title}">
      <button class="pf-view" type="button">
        <span class="pf-empty">${icon('picture', 25)}<span>选择图片</span></span>
        <img hidden alt="${title}预览" loading="lazy" draggable="false">
        <span class="pf-expand" hidden>${icon('expand', 14)}</span>
      </button>
      <div class="pf-info">
        <div class="pf-title">${title}<span class="pf-state" role="status"></span></div>
        ${key === 'ref' ? '<p class="pf-guide"></p>' : ''}
        <div class="pf-tools">
          <button type="button" class="pf-pick">${icon('upload')}<span></span></button>
          <button type="button" class="pf-remove" aria-label="移除${title}">移除</button>
          <button type="button" class="pf-undo" aria-label="撤销${title}修改">${icon('undo', 14)}撤销</button>
        </div>
        <p class="pf-error" role="alert"></p>
      </div>
    </section>`
  }

  window.mountPointForm = function mountPointForm(container, { point, project, areas = [], onSave, onCancel, readImage }) {
    const demo = project === 'demo'
    const uid = 'zd-pf-' + (++instance)
    const form = document.createElement('form')
    const get = (selector, scope = form) => scope.querySelector(selector)
    const events = new AbortController()
    const listen = (element, type, callback) => element.addEventListener(type, callback, {signal: events.signal})
    const slots = {}
    const original = {}
    let saving = false
    let closed = false
    form.noValidate = true
    form.autocomplete = 'off'
    form.className = 'zd-pointform'
    form.innerHTML = `<div class="pf-fields">
      <label><span>点位名称 <em aria-hidden="true">*</em></span>
        <input name="name" required maxlength="30" placeholder="如 主入口门楼"></label>
      <label><span>所属区域 <em aria-hidden="true">*</em></span>
        <input name="area" list="${uid}-areas" required maxlength="16" placeholder="输入或选择"></label>
      <label><span>位置地标 <small>选填</small></span>
        <input name="landmark" maxlength="28" placeholder="如 江汉门内侧"></label>
      <datalist id="${uid}-areas"></datalist>
    </div>
    <label class="pf-hint"><span>负责人验收提示 <small class="pf-count"></small></span>
      <textarea name="hint" maxlength="280" rows="3" placeholder="如 拍全门楼正面，检查主色、活动名称和两侧标识是否与效果图一致。"></textarea>
    </label>
    ${imageBox('ref')}
    ${demo ? `<details class="pf-examples">
      <summary>${icon('picture', 18)}演示图片 <small class="pf-total"></small><span>${icon('down', 18)}</span></summary>
      <p>两张图仅用于演示。请分别选图、拖放，或聚焦对应图片区域后粘贴。</p>
      <div class="pf-pair">${imageBox('match')}${imageBox('wrong')}</div>
    </details>` : ''}
    <p class="pf-error pf-main-error" role="alert"></p>
    <div class="pf-actions">
      <button type="button" class="btn pf-cancel">取消</button>
      <button type="submit" class="btn primary pf-save">${icon('check', 18)}<span>保存点位</span></button>
    </div>`
    const message = get('.pf-main-error')
    const text = key => form.elements.namedItem(key)
    const countHint = () => { get('.pf-count').textContent = text('hint').value.length + ' / 280' }
    for (const value of new Set(areas.filter(Boolean))) {
      const option = document.createElement('option')
      option.value = value
      get('datalist').append(option)
    }
    for (const key of Object.keys(fields)) {
      const input = text(key)
      input.value = point[key] || ''
      original[key] = input.value
      listen(input, 'input', () => {
        input.removeAttribute('aria-invalid')
        message.textContent = ''
        if (key === 'hint') countHint()
      })
    }
    countHint()
    const pending = () => Object.values(slots).some(s => s.loading)
    const dirty = () => !closed && (pending() ||
      Object.keys(fields).some(k => text(k).value !== original[k]) ||
      Object.values(slots).some(s => s.src !== s.initial))
    function refresh() {
      get('.pf-save').disabled = saving || pending()
      get('.pf-save span').textContent = saving ? '正在保存…' : pending() ? '正在读取图片…' : '保存点位'
      if (demo) get('.pf-total').textContent = [slots.match, slots.wrong].filter(s => s?.src).length + ' / 2'
      for (const control of form.querySelectorAll('input, textarea, button')) {
        if (control.matches('.pf-save')) continue
        const slot = control.closest('[data-slot]')
        control.disabled = saving || !!(slot && slots[slot.dataset.slot]?.loading)
      }
    }
    function draw(s) {
      const {box, src, key, initial} = s
      const has = !!src
      const changed = src !== initial
      const image = get('img', box)
      if (has && image.getAttribute('src') !== src) image.src = src
      if (!has) image.removeAttribute('src')
      image.hidden = !has
      get('.pf-expand', box).hidden = !has
      get('.pf-empty', box).hidden = has
      get('.pf-view', box).setAttribute('aria-label', (has ? '预览' : '选择') + labels[key])
      get('.pf-pick span', box).textContent = has ? '更换图片' : '上传图片'
      get('.pf-pick', box).setAttribute('aria-label', (has ? '更换' : '上传') + labels[key])
      get('.pf-remove', box).hidden = !has
      get('.pf-undo', box).hidden = !changed
      get('.pf-state', box).textContent = s.loading ? '读取中…' : !changed ? '' : !has ? '已移除' : initial ? '已替换' : '已添加'
      if (key === 'ref') {
        const tip = !has ? '没有效果图时，打卡照片需人工复核。'
          : point.status && point.status !== 'missing' ? '更换效果图后，已打卡的照片将重新比对。' : ''
        get('.pf-guide', box).textContent = '可选择文件、拖入图片或直接粘贴。' + tip
      }
      refresh()
    }
    function change(s, next) {
      s.src = next
      s.box.classList.remove('pf-zoom')
      get('.pf-view', s.box).setAttribute('aria-expanded', 'false')
      get('.pf-error', s.box).textContent = ''
      message.textContent = ''
      draw(s)
    }
    async function receive(s, file) {
      if (!file || closed || saving || s.loading) return
      const error = get('.pf-error', s.box)
      if (file.type && !file.type.startsWith('image/')) {
        error.textContent = '请选择一张图片。'
        return
      }
      s.loading = true
      error.textContent = ''
      draw(s)
      try {
        const result = await readImage(file)
        if (!closed) {
          if (typeof result !== 'string' || !result.startsWith('data:image/jpeg;base64,')) throw Error('图片格式不支持，请换一张图片。')
          change(s, result)
        }
      } catch (err) {
        if (!closed) error.textContent = err?.message || '图片读取失败，请重试。'
      } finally {
        s.loading = false
        if (!closed) draw(s)
      }
    }
    for (const box of form.querySelectorAll('[data-slot]')) {
      const key = box.dataset.slot
      const initial = point[key + 'Url'] || ''
      const s = slots[key] = {box, key, initial, src:initial, loading:false}
      const input = get('input', box)
      const view = get('.pf-view', box)
      listen(input, 'change', event => {
        // The main app also listens for camera input changes on document.
        event.stopPropagation()
        const file = input.files[0]
        input.value = ''
        receive(s, file)
      })
      listen(view, 'click', () => {
        if (!s.src) return input.click()
        view.setAttribute('aria-expanded', String(box.classList.toggle('pf-zoom')))
      })
      listen(get('.pf-pick', box), 'click', () => input.click())
      listen(get('.pf-remove', box), 'click', () => change(s, ''))
      listen(get('.pf-undo', box), 'click', () => change(s, initial))
      listen(get('img', box), 'error', () => {
        if (s.src) get('.pf-error', box).textContent = '无法预览，请重新选图。'
      })
      draw(s)
    }
    function targetSlot(event) {
      const zone = event.target.closest?.('[data-slot]')
      return zone && form.contains(zone) ? slots[zone.dataset.slot] : slots.ref
    }
    listen(document, 'paste', event => {
      if (!form.isConnected || event.defaultPrevented || !form.getClientRects().length) return
      const modal = form.closest('dialog')
      if (!form.contains(event.target) && event.target !== document.body && event.target !== document &&
          !(modal && modal.contains(event.target))) return
      const file = Array.from(event.clipboardData?.files || []).find(f => f.type.startsWith('image/'))
      if (!file) return
      event.preventDefault()
      receive(targetSlot(event), file)
    })
    const clearDrag = () => form.querySelectorAll('.pf-over').forEach(box => box.classList.remove('pf-over'))
    listen(form, 'dragover', event => {
      if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      const s = targetSlot(event)
      if (!s.box.classList.contains('pf-over')) {
        clearDrag()
        s.box.classList.add('pf-over')
      }
    })
    listen(form, 'dragleave', event => { if (!form.contains(event.relatedTarget)) clearDrag() })
    listen(form, 'drop', event => {
      event.preventDefault()
      clearDrag()
      const files = event.dataTransfer?.files
      if (files?.length) receive(targetSlot(event), files[0])
    })
    listen(get('.pf-cancel'), 'click', () => { if (!saving) onCancel() })
    listen(form, 'submit', async event => {
      event.preventDefault()
      if (closed || saving || pending()) return
      const payload = {}
      message.textContent = ''
      for (const [key, [label, limit]] of Object.entries(fields)) {
        const input = text(key)
        const value = input.value.trim()
        if ((input.required && !value) || value.length > limit) {
          message.textContent = !value ? '请填写' + label + '。' : label + '不能超过 ' + limit + ' 字。'
          input.setAttribute('aria-invalid', 'true')
          input.focus()
          return
        }
        payload[key] = value
      }
      for (const s of Object.values(slots)) {
        if (s.src !== s.initial) payload[s.key] = s.src || null
      }
      saving = true
      refresh()
      try {
        if (await onSave(payload) === false || closed) return
        for (const key of Object.keys(fields)) original[key] = text(key).value
        for (const s of Object.values(slots)) {
          s.initial = s.src
          draw(s)
        }
      } catch (err) {
        if (!closed) message.textContent = err?.message || '保存失败，请重试。'
      } finally {
        saving = false
        if (!closed) refresh()
      }
    })
    container.replaceChildren(form)
    return { dirty, destroy() {
      closed = true
      events.abort()
      form.remove()
    }}
  }
})()

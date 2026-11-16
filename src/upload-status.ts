import {useCallback, useEffect, useRef, useState} from 'react'
import {api, errorMessage} from './api'
import type {UploadPolicy} from '../shared/upload-policy'

export type UploadStatus = {cosConfigured: boolean; uploadPolicy: UploadPolicy}

export function useUploadStatus(enabled = true) {
  const [data, setData] = useState<UploadStatus>()
  const [error, setError] = useState('')
  const mounted = useRef(false)
  const generation = useRef(0)
  const refresh = useCallback(async () => {
    const request = ++generation.current
    try {
      const result = await api<UploadStatus>('/status')
      if (mounted.current && request === generation.current) {setData(result); setError('')}
      return result
    } catch (error) {
      if (mounted.current && request === generation.current) setError(errorMessage(error))
      throw error
    }
  }, [])
  useEffect(() => {
    mounted.current = true
    if (!enabled) return () => {mounted.current = false}
    const reload = () => {if (document.visibilityState === 'visible') void refresh().catch(() => {})}
    void refresh().catch(() => {})
    window.addEventListener('focus', reload)
    window.addEventListener('class-upload-policy-changed', reload)
    return () => {
      mounted.current = false
      generation.current++
      window.removeEventListener('focus', reload)
      window.removeEventListener('class-upload-policy-changed', reload)
    }
  }, [enabled, refresh])
  return {data, error, loading: enabled && !data && !error, refresh, reload: () => {void refresh().catch(() => {})}}
}

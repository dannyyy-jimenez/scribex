# 31-kubernetes-cluster: MCP session

Every tool call made to build this diagram, with the server responses (links elided).

## diagram_check

```
quality 88.1/100 · 13 nodes · 12 edges · 0 crossings · 848×1042px
```

## diagram_create (303 tokens of source)

```
id: YJr3MZR1Qjo9AChzGFldzA
version: 1vygm0nr1rw
expires: 2026-12-12T00:50:01.000Z
view (anyone with this link): <link>
scene (for @scribex/web): <link>
excalidraw: <link>
quality 88.1/100 · 13 nodes · 12 edges · 0 crossings · 848×1042px
```

## diagram_patch: add second worker node (162 tokens of patch vs 466 tokens for the full source)

```
group node2: Worker node 2 [compute] {
  + kubelet2: kubelet [compute]
  + proxy2: kube-proxy | iptables, IPVS [infra]
  + cri2: containerd | CRI [infra]
  + pod3: Pod | api-55d8 [compute]
  + pod4: Pod | api-55d8 [compute]
  + dns: CoreDNS | cluster DNS [infra]
  + metrics: metrics-server [compute]
}
+ api -> kubelet2: pod specs (watch)
+ kubelet2 -> cri2
+ cri2 -> pod3, dns
+ cri2 -> registry: pull image
+ cri2 -> metrics, pod4
+ api -> proxy2: endpoints (watch)
```

```
version: 1xzvbpf6rpl
applied:
+ group node2: Worker node 2 [compute]
+ kubelet2: kubelet [compute, group=node2]
+ proxy2: kube-proxy | iptables, IPVS [infra, group=node2]
+ cri2: containerd | CRI [infra, group=node2]
+ pod3: Pod | api-55d8 [compute, group=node2]
+ pod4: Pod | api-55d8 [compute, group=node2]
+ dns: CoreDNS | cluster DNS [infra, group=node2]
+ metrics: metrics-server [compute, group=node2]
+ api -> kubelet2: pod specs (watch)
+ kubelet2 -> cri2
+ cri2 -> pod3
+ cri2 -> dns
+ cri2 -> registry: pull image
+ cri2 -> metrics
+ cri2 -> pod4
+ api -> proxy2: endpoints (watch)
quality 83.3/100 · 20 nodes · 20 edges · 0 crossings · 1583×1090px
```

## diagram_patch: admission webhooks and cloud controller (70 tokens of patch vs 526 tokens for the full source)

```
group cp {
  + webhooks: Admission webhooks | policy, mutation [compute]
  + ccm: cloud-controller-manager | LBs, routes [compute]
}
+ cloud: Cloud provider API [external]
+ api -> webhooks: admission review
+ ccm -> api: watch services, nodes
+ ccm -> cloud
```

```
version: 17ev677vv52
applied:
+ webhooks: Admission webhooks | policy, mutation [compute, group=cp]
+ ccm: cloud-controller-manager | LBs, routes [compute, group=cp]
+ cloud: Cloud provider API [external]
+ api -> webhooks: admission review
+ ccm -> api: watch services, nodes
+ ccm -> cloud
quality 82.7/100 · 23 nodes · 23 edges · 0 crossings · 2055×1100px
```

## diagram_history

```
[
 {
  "key": "0mxjn1ubi0000mcp",
  "version": "17ev677vv52",
  "ops": 13,
  "msg": "admission webhooks and cloud controller"
 },
 {
  "key": "0mxjn1uan0000mcp",
  "version": "1xzvbpf6rpl",
  "ops": 30,
  "msg": "add second worker node"
 },
 {
  "key": "0mxjn1u9o0000mcp",
  "version": "1vygm0nr1rw",
  "ops": 52,
  "msg": "create"
 }
]
```

package main

import (
"fmt"
"strings"
)

type User struct {
name string
age int
}

func (u User) label() string {
return fmt.Sprintf("%s (%d)", strings.TrimSpace(u.name), u.age)
}

func greet(users []User) []string {
messages := make([]string, 0, len(users))
for _, user := range users {
if user.age >= 18 {
messages = append(messages, "Hello, "+user.label())
} else {
messages = append(messages, "Hi, "+strings.ToUpper(user.name))
}
}
return messages
}

func main() {
users := []User{{name:"ada",age:36},{name:"linus",age:17}}
for _, message := range greet(users) {
fmt.Println(message)
}
}

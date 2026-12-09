#include <stdio.h>
#include <string.h>

typedef struct {
char name[32];
int age;
} User;

static const char *greeting(const User *user) {
if (user->age >= 18) {
return "Hello";
}
return "Hi";
}

int main(void) {
User users[] = {{"ada", 36}, {"linus", 17}};
size_t count = sizeof(users) / sizeof(users[0]);
for (size_t i = 0; i < count; ++i) {
printf("%s, %s!\n", greeting(&users[i]), users[i].name);
}
return 0;
}
